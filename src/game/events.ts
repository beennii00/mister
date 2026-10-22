// Eventos con decisiones. Cada opción modifica el estado real de la carrera.
import type { Career, EffectTag, EventChoice, GameEvent, NewsKind, Player, Position, Tone } from './types';
import { BOARD_TRAIT_LABEL, DIVISION_TITLE, GIANT_CLUBS, assignNumbers, baseWage, boardTrait, makePlayer, playerValue, roundMoney } from './data';
import { OBJ_STEPS, club, hasPlayed, lcFirst, nextFixture, objectiveLabel, objectiveText, positionOf, table, totalMatchdays, userClub, userCupTie, userDivision } from './league';
import { EFFECTS, validateDilemma, type Dilemma, type EffectKey } from './dilemmas';
import { APPROACHES, FORMATIONS, autoLineup, effRating, posPenalty } from './team';
import { buildSheet, simulateMatch, aiApproach } from './sim';
import { makeRng, clamp, hashString, type Rng } from './rng';
import { addNews, board, ensureLineup, fans, finances, fmtMoney, money, moraleAll, moraleOne, teamMorale } from './common';
import { MAX_SQUAD, executeSale, maybeIncomingOffer, sellBlocker, squadRef } from './transfers';
import { marketHasUpgrade, memoryFacts, promiseBlocker, promiseNoSell, promisePlayingTime, promisePoints, promiseSigning, promiseTag, trustNote, trusted, weakestLine } from './promises';

interface Draft { kicker: string; title: string; body: string; playerId?: string; data: Record<string, number | string>; choices: EventChoice[] }

interface EventDef {
  id: string;
  news: NewsKind;
  cooldown: number;
  weight(c: Career): number;
  create(c: Career, rng: Rng): Draft | null;
  resolve(c: Career, ev: GameEvent, choice: string, rng: Rng): string;
  /** Titular de la Gaceta para cada opción, en voz de periódico (se calcula antes de resolver: el jugador puede irse). */
  headlines(c: Career, ev: GameEvent, who: string): Record<string, string>;
  /** Condición que se evalúa en vivo (al mostrar y al resolver), no solo al crear el evento. */
  check?(c: Career, ev: GameEvent, choice: string): string | null;
}

const planCost = (c: Career) => roundMoney(Math.max(250_000, finances(c).budget * 0.05));
const needCash = (c: Career, amount: number) => (c.balance < amount ? `Caja insuficiente (necesitas ${fmtMoney(amount)})` : null);

const pos = (text: string): EffectTag => ({ text, tone: 'pos' });
const neg = (text: string): EffectTag => ({ text, tone: 'neg' });
const neu = (text: string): EffectTag => ({ text, tone: 'neu' });
const squad = (c: Career) => userClub(c).squad;
const findP = (c: Career, id?: string | number) => squad(c).find((p) => p.id === id);
const lastResults = (c: Career, n: number) =>
  c.results.slice(-n).map((r) => {
    const home = r.home === c.clubId;
    const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
    return gf > ga ? 'W' : gf < ga ? 'L' : 'D';
  });
/** Objetivo en palabras, en la división del usuario. */
const objOf = (c: Career, t: number) => objectiveLabel(t, userDivision(c));
/** Titulares disponibles ahora mismo. */
const starters = (c: Career) => c.lineup.map((id) => findP(c, id ?? undefined)).filter((p): p is Player => !!p && !p.out);
/** Una de varias redacciones del mismo hecho, elegida por semilla y jornada sin consumir el azar de la partida. */
const vary = <T>(c: Career, id: string, versions: T[]): T => versions[hashString(`${c.seed}:${abs(c)}:${id}`) % versions.length];

// ——— Dilemas de la IA: efectos del catálogo cerrado aplicados con magnitudes fijas ———
const TOPIC_LABEL: Record<Dilemma['topic'], string> = { vestuario: 'Vestuario', junta: 'Junta directiva', prensa: 'Prensa', finanzas: 'Finanzas', cantera: 'Cantera' };
/** Lo que mueve un efecto de caja: pequeño respecto al presupuesto del club. */
const dilemmaCash = (c: Career) => roundMoney(clamp(finances(c).budget * 0.02, 40_000, 600_000));
function effectTag(key: EffectKey, amount: number, who?: string): EffectTag {
  const t = EFFECTS[key].tone;
  const text: Record<EffectKey, string> = {
    vestuario_mas: 'Vestuario +4', vestuario_menos: 'Vestuario −4', aficion_mas: 'Afición +4', aficion_menos: 'Afición −4',
    junta_mas: 'Junta +4', junta_menos: 'Junta −4', caja_mas: fmtMoney(amount, true), caja_menos: `−${fmtMoney(amount)}`,
    forma_mas: 'Mejor forma del once', forma_menos: 'Peor forma del once', fisico_mas: 'Físico del once +6', fisico_menos: 'Físico del once −6',
    palabra_mas: 'Tu palabra +3', palabra_menos: 'Tu palabra −3', jugador_mas: `Moral de ${who} +10`, jugador_menos: `Moral de ${who} −10`,
  };
  return { text: text[key], tone: t };
}
function applyEffect(c: Career, key: EffectKey, amount: number, p?: Player) {
  const xi = starters(c);
  switch (key) {
    case 'vestuario_mas': return moraleAll(c, 4);
    case 'vestuario_menos': return moraleAll(c, -4);
    case 'aficion_mas': return fans(c, 4);
    case 'aficion_menos': return fans(c, -4);
    case 'junta_mas': return board(c, 4);
    case 'junta_menos': return board(c, -4);
    case 'caja_mas': return money(c, amount, 'Decisión del despacho');
    case 'caja_menos': return money(c, -amount, 'Decisión del despacho');
    case 'forma_mas': for (const x of xi) x.form = clamp(x.form + 0.3, 4, 9.5); return;
    case 'forma_menos': for (const x of xi) x.form = clamp(x.form - 0.3, 4, 9.5); return;
    case 'fisico_mas': for (const x of xi) x.fitness = clamp(x.fitness + 6, 0, 100); return;
    case 'fisico_menos': for (const x of xi) x.fitness = clamp(x.fitness - 6, 30, 100); return;
    case 'palabra_mas': c.credibility = clamp(c.credibility + 3, 0, 100); return;
    case 'palabra_menos': c.credibility = clamp(c.credibility - 3, 0, 100); return;
    case 'jugador_mas': if (p) moraleOne(p, 10); return;
    case 'jugador_menos': if (p) moraleOne(p, -10); return;
  }
}
const dilemmaKeys = (ev: GameEvent, choice: string) => String(ev.data[`e${'abc'.indexOf(choice)}`] ?? '').split(',').filter(Boolean) as EffectKey[];

const DEFS: EventDef[] = [
  {
    id: 'oferta_estrella', news: 'mercado', cooldown: 99, // una vez por temporada
    headlines: (_c, ev, who) => ({ aceptar: `${who} se marcha al ${ev.data.buyer}`, rechazar: `El míster cierra la puerta al ${ev.data.buyer}: ${who} no se vende`, intocable: `«${who} no se vende»: el míster lo declara intocable`, blindar: `El club blinda a ${who} tras el interés del ${ev.data.buyer}` }),
    weight: (c) => (c.md >= 3 && c.md <= totalMatchdays(c) - 3 ? 1.1 : 0),
    create(c, rng) {
      const p = [...squad(c)].sort((a, b) => b.ovr - a.ovr)[0];
      const buyer = rng.pick(GIANT_CLUBS);
      const amount = roundMoney(playerValue(p) * rng.float(1.25, 1.5));
      const newWage = roundMoney(p.wage * 1.45);
      const amb = p.personality === 'ambicioso';
      return {
        kicker: 'Mercado · Oferta formal', playerId: p.id,
        ...vary(c, 'oferta_estrella', [
          { title: `El ${buyer} va a por ${p.name}`, body: `El ${buyer} ha presentado una oferta formal de ${fmtMoney(amount)} por ${p.name}, tu jugador más determinante (${p.ovr} de media). El jugador está tentado: puede ser el salto de su carrera. La decisión es tuya.` },
          { title: `${p.name}, en la agenda del ${buyer}`, body: `Llamada a primera hora: el ${buyer} pone ${fmtMoney(amount)} sobre la mesa por ${p.name} (${p.ovr} de media), el jugador que más pesa en tu once. Al futbolista le brillan los ojos; la última palabra es tuya.` },
          { title: `El ${buyer} pone dinero por ${p.name}`, body: `El ${buyer} no se anda con rodeos: ${fmtMoney(amount)} por ${p.name}, tu jugador más determinante (${p.ovr} de media). Su entorno ya sueña con el salto. Decides tú.` },
        ]),
        data: { buyer, amount, newWage },
        choices: [
          { id: 'aceptar', label: 'Aceptar la oferta', desc: 'Ingresas una cifra enorme, pero el equipo pierde a su referente.', effects: [pos(fmtMoney(amount, true)), neg('Pierdes a tu mejor jugador'), neg('Vestuario −4 · Afición −5')] },
          { id: 'rechazar', label: 'No está en venta', desc: 'Mantienes el nivel del equipo. Él no lo va a entender.', effects: [neg(`Moral de ${p.name} −${amb ? 18 : 10}`), pos('Afición +4')] },
          { id: 'intocable', label: 'Rechazar y declararlo intocable', desc: 'Lo dices en público: no se vende esta temporada. Si lo vendes, la grada no lo olvidará.', effects: [promiseTag('No se venderá hasta final de temporada'), pos(`Afición +${trusted(c, 6)} · ${p.name} +${trusted(c, 8)}${trustNote(c)}`)] },
          { id: 'blindar', label: 'Rechazar y blindarlo', desc: 'Nuevo contrato de cuatro años con un salario mucho mayor.', effects: [neg(`Salario ${fmtMoney(p.wage)} → ${fmtMoney(newWage)}/año`), pos('Moral +12'), pos('Contrato hasta 4 años')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'aceptar' ? (findP(c, ev.playerId) ? sellBlocker(c, String(ev.playerId)) : 'El jugador ya no está en el club') : choice === 'intocable' ? promiseBlocker(c, 'no_sell', String(ev.playerId)) : null),
    resolve(c, ev, choice, rng) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'aceptar') {
        executeSale(c, p, Number(ev.data.amount), String(ev.data.buyer), rng);
        board(c, 4);
        return `${p.name} se marcha al ${ev.data.buyer} por ${fmtMoney(Number(ev.data.amount))}. La caja respira; el vestuario, no tanto.`;
      }
      if (choice === 'intocable') {
        promiseNoSell(c, p, ev.def);
        fans(c, trusted(c, 6));
        moraleOne(p, trusted(c, 8));
        return `«${p.name} no se vende». Lo has dicho delante de las cámaras: ahora es una promesa hasta final de temporada.`;
      }
      if (choice === 'rechazar') {
        moraleOne(p, p.personality === 'ambicioso' ? -18 : -10);
        fans(c, 4);
        return `${p.name} se queda, pero su gesto serio en el entrenamiento lo dice todo.`;
      }
      p.wage = Number(ev.data.newWage);
      p.contract = 4;
      moraleOne(p, 12);
      return `${p.name} firma la renovación y manda un mensaje a la grada: «Aquí soy feliz».`;
    },
  },
  {
    id: 'canterano_minutos', news: 'cantera', cooldown: 6,
    headlines: (_c, _ev, who) => ({ titular: `${who} se gana la titularidad`, plan: `${who} estrena un plan de trabajo a medida`, prometer: `El míster promete minutos a ${who}`, paciencia: `El míster pide paciencia a ${who}` }),
    weight: (c) => (youngCandidates(c).length && c.md >= 2 ? 0.6 : 0),
    create(c, rng) {
      const p = rng.weighted(youngCandidates(c), (x) => x.pot - x.ovr);
      return {
        kicker: 'Vestuario · Cantera', playerId: p.id,
        ...vary(c, 'canterano_minutos', [
          { title: `${p.name} pide paso`, body: `${p.name} (${p.age} años, ${p.ovr} de media y potencial ${p.pot}) ha pedido una reunión. Siente que entrena mejor que algunos titulares y quiere minutos ya. Su agente deja caer que hay clubes interesados.` },
          { title: `${p.name} llama a la puerta del once`, body: `${p.name} (${p.age} años, ${p.ovr} de media, techo de ${p.pot}) te espera a la salida del entrenamiento. Dice que está para jugar ya, y su agente deja caer que hay clubes preguntando.` },
          { title: `${p.name} se cansa de esperar`, body: `En la ciudad deportiva todos hablan de ${p.name}: ${p.age} años, ${p.ovr} de media y potencial ${p.pot}. Él lo sabe y pide minutos; su agente, mientras, escucha a otros clubes.` },
        ]),
        data: {},
        choices: [
          { id: 'titular', label: 'Darle la titularidad', desc: 'Entra en el once del próximo partido y gana confianza.', effects: [neu('Entra en el once'), pos('Moral +15 · Potencial +2'), neg('El titular desplazado se enfada')] },
          { id: 'plan', label: 'Plan de desarrollo individual', desc: 'Entrenador específico y seguimiento diario. El resultado no está garantizado.', effects: [neg(`−${fmtMoney(planCost(c))}`), pos('Media +1 a +3, sin superar su potencial'), pos('Moral +5')] },
          { id: 'prometer', label: 'Prometerle minutos', desc: 'Le das tu palabra. El motor llevará la cuenta partido a partido.', effects: [promiseTag('Titular en 2 de las próximas 3 jornadas'), pos(`Moral +${trusted(c, 10)}${trustNote(c)}`)] },
          { id: 'paciencia', label: 'Pedirle paciencia', desc: 'Su momento llegará... o eso le dices.', effects: [neg('Moral −12'), neg('Podría pedir salir')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'plan' ? needCash(c, planCost(c)) ?? (c.mods.devPlans[String(ev.playerId)] === c.season ? 'Ya tuvo un plan esta temporada' : null) : choice === 'prometer' ? promiseBlocker(c, 'playing_time', String(ev.playerId)) : null),
    resolve(c, ev, choice, rng) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'titular') {
        const cl = userClub(c);
        const slots = FORMATIONS[cl.formation];
        let best = -1, bestScore = Infinity;
        slots.forEach((s, i) => {
          if (s.pos === 'POR' && p.pos !== 'POR') return;
          const occ = findP(c, c.lineup[i] ?? undefined);
          const score = posPenalty(p.pos, s.pos) * 10 + (occ ? effRating(occ, s.pos) : 0);
          if (score < bestScore) { bestScore = score; best = i; }
        });
        const displaced = findP(c, c.lineup[best] ?? undefined);
        c.lineup = c.lineup.map((id) => (id === p.id ? null : id));
        c.lineup[best] = p.id;
        if (displaced && displaced.id !== p.id) moraleOne(displaced, -6);
        moraleOne(p, 15);
        p.pot = Math.min(95, p.pot + 2);
        ensureLineup(c);
        return `${p.name} será titular en el próximo partido${displaced && displaced.id !== p.id ? `; ${displaced.name} se queda fuera y no lo disimula` : ''}.`;
      }
      if (choice === 'plan') {
        money(c, -planCost(c), `Plan de desarrollo: ${p.name}`);
        c.mods.devPlans[p.id] = c.season;
        p.ovr = Math.min(Math.max(p.pot, p.ovr), p.ovr + rng.int(1, 3));
        moraleOne(p, 5);
        return `${p.name} arranca su plan individual y ya se nota: sube a ${p.ovr} de media.`;
      }
      if (choice === 'prometer') {
        promisePlayingTime(c, p, ev.def);
        moraleOne(p, trusted(c, 10));
        return `Le das tu palabra a ${p.name}: será titular en al menos 2 de los próximos 3 partidos. Ponlo en el once: el motor lleva la cuenta.`;
      }
      moraleOne(p, -12);
      return `${p.name} acepta esperar, pero sale del despacho con cara de pocos amigos.`;
    },
  },
  {
    id: 'capitan_queja', news: 'vestuario', cooldown: 6,
    headlines: (_c, ev, who) => ({ publico: `El míster da la razón a ${who} en público`, privado: `${who} y el míster firman la paz a puerta cerrada`, refuerzo: `El míster promete a ${who} un refuerzo para la ${ev.data.line}`, autoridad: `El míster recuerda a ${who} quién manda` }),
    weight: (c) => (lastResults(c, 3).filter((r) => r === 'L').length >= 2 && findP(c, userClub(c).captainId) ? 1.6 : 0),
    create(c) {
      const cap = findP(c, userClub(c).captainId)!;
      const losses = lastResults(c, 3).filter((r) => r === 'L').length;
      const { line, minOvr } = weakestLine(c);
      return {
        kicker: 'Vestuario · Capitán', playerId: cap.id,
        ...vary(c, 'capitan_queja', [
          { title: `${cap.name} da un golpe en la mesa`, body: `El capitán ${cap.name} ha pedido hablar contigo tras ${losses} derrotas en los últimos tres partidos. Cree que el equipo ha perdido la identidad y que algunos compañeros no están dando la talla. El vestuario espera tu reacción.` },
          { title: `El capitán ${cap.name} rompe el silencio`, body: `${losses} derrotas en tres partidos y el capitán ya no se calla. ${cap.name} cree que el equipo ha perdido el rumbo y que hay compañeros que no están a la altura. Todo el vestuario mira cómo respondes.` },
          { title: `${cap.name} pide explicaciones`, body: `${cap.name} cierra la puerta del despacho: tras ${losses} derrotas en los últimos tres partidos, el capitán siente que el equipo se desdibuja y señala a algunos compañeros. Tu respuesta marcará al grupo.` },
        ]),
        data: { losses, line, minOvr },
        choices: [
          { id: 'publico', label: 'Darle la razón en público', desc: 'Respaldas al capitán delante de todos.', effects: [pos('Vestuario +5'), pos(`${cap.name} +8`), neg('Junta −4: imagen de debilidad')] },
          { id: 'privado', label: 'Reunión a puerta cerrada', desc: 'Escuchas, pactas y no sale nada de la sala.', effects: [pos(`${cap.name} +10`), pos('Vestuario +2')] },
          { id: 'refuerzo', label: `Prometerle un refuerzo para la ${line}`, desc: `Llegará alguien de ${minOvr} o más de media antes de 3 jornadas. Tendrás que ficharlo tú.`, effects: [promiseTag(`Fichar para la ${line} (media ${minOvr}+) en 3 jornadas`), pos(`${cap.name} +${trusted(c, 8)} · Vestuario +${trusted(c, 3)}${trustNote(c)}`)] },
          { id: 'autoridad', label: 'Recordarle quién manda', desc: 'Aquí las decisiones las toma el míster.', effects: [neg(`${cap.name} −15 y peor forma`), pos('Junta +3'), neg('Vestuario −2')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'refuerzo'
      ? promiseBlocker(c, 'sign_position', String(ev.playerId)) ?? (marketHasUpgrade(c, ev.data.line as 'defensa', Number(ev.data.minOvr)) ? null : `No hay en el mercado nadie que mejore la ${ev.data.line}`)
      : null),
    resolve(c, ev, choice) {
      const cap = findP(c, ev.playerId);
      if (!cap) return 'El capitán ya no está en el club.';
      if (choice === 'refuerzo') {
        const line = ev.data.line as 'defensa' | 'medio' | 'ataque';
        promiseSigning(c, cap, line, Number(ev.data.minOvr), ev.def);
        moraleOne(cap, trusted(c, 8));
        moraleAll(c, trusted(c, 3));
        return `Prometes a ${cap.name} un refuerzo para la ${line} antes de tres jornadas. El mercado te espera.`;
      }
      if (choice === 'publico') { moraleAll(c, 5); moraleOne(cap, 8); board(c, -4); return 'El vestuario cierra filas, aunque en el palco no gusta ver al míster cediendo.'; }
      if (choice === 'privado') { moraleOne(cap, 10); moraleAll(c, 2); return `Conversación larga y sincera. ${cap.name} sale reforzado.`; }
      moraleOne(cap, -15); cap.form = clamp(cap.form - 0.5, 4, 9.5); board(c, 3); moraleAll(c, -2);
      return `${cap.name} acata, pero la relación queda tocada. La junta aplaude la mano dura.`;
    },
  },
  {
    id: 'junta_objetivo', news: 'junta', cooldown: 99,
    headlines: (c, ev) => (ev.data.mode === 'subir'
      ? { aceptar: `El míster recoge el guante: ${lcFirst(objOf(c, Number(ev.data.nt)))}`, rechazar: 'El míster frena a la junta y mantiene el objetivo' }
      : { aceptar: 'La junta rebaja el objetivo y recorta el presupuesto', rechazar: 'El míster mantiene el objetivo pese a la mala racha' }),
    weight(c) {
      if (c.md < 7 || c.md > 12) return 0;
      const p = positionOf(c), t = c.board.target;
      return (p <= t - 2 && t > 1) || p >= t + 3 ? 1.4 : 0;
    },
    create(c): Draft {
      const p = positionOf(c), t = c.board.target;
      const steps = OBJ_STEPS[userDivision(c)];
      const idx = steps.findIndex((x) => x >= t);
      if (p <= t - 2) {
        const nt = steps[Math.max(0, idx - 1)];
        return {
          kicker: 'Junta directiva · Objetivos',
          ...vary(c, 'junta_subir', [
            { title: 'La junta sube el listón', body: `Vais ${p}º y el consejo está encantado. Proponen ampliar el objetivo a «${objOf(c, nt)}» con una prima un 50% mayor si lo consigues. Rechazarlo se leería como falta de ambición.` },
            { title: 'El palco quiere más', body: `El equipo va ${p}º y en el palco se frotan las manos. El consejo propone un objetivo más ambicioso, «${objOf(c, nt)}», con una prima un 50% mayor si se logra. Decir que no sonaría a poca ambición.` },
          ]),
          data: { mode: 'subir', nt },
          choices: [
            { id: 'aceptar', label: 'Aceptar el reto', desc: 'Más presión, más recompensa.', effects: [neu(`Objetivo: ${objOf(c, nt)}`), pos('Prima de objetivo +50%'), pos('Junta +5')] },
            { id: 'rechazar', label: 'Mantener el objetivo actual', desc: 'Prudencia ante todo.', effects: [neg('Junta −6')] },
          ],
        };
      }
      const nt = steps[Math.min(steps.length - 1, idx + 1)];
      const cut = roundMoney(Math.max(300_000, finances(c).budget * 0.08));
      return {
        kicker: 'Junta directiva · Objetivos',
        ...vary(c, 'junta_bajar', [
          { title: 'La junta rebaja las expectativas', body: `Con el equipo ${p}º, el consejo propone rebajar el objetivo a «${objOf(c, nt)}» a cambio de recortar ${fmtMoney(cut)} del presupuesto. Mantener el objetivo actual supone seguir con la soga al cuello.` },
          { title: 'El consejo pide realismo', body: `El equipo es ${p}º y el consejo se pone realista: ofrece bajar el objetivo a «${objOf(c, nt)}», pero recortando ${fmtMoney(cut)} del presupuesto. Mantener el reto actual es seguir con la soga al cuello.` },
        ]),
        data: { mode: 'bajar', nt, cut },
        choices: [
          { id: 'aceptar', label: 'Aceptar el nuevo objetivo', desc: 'Respiras, pero pierdes recursos.', effects: [neu(`Objetivo: ${objOf(c, nt)}`), neg(`−${fmtMoney(cut)}`), pos('Junta +3')] },
          { id: 'rechazar', label: 'Mantener el objetivo y la presión', desc: 'Confías en remontar.', effects: [neg('Junta −2'), pos('Vestuario +3: valoran tu ambición')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const nt = Number(ev.data.nt);
      if (ev.data.mode === 'subir') {
        if (choice === 'aceptar') { c.board.target = nt; c.mods.bonusMult = 1.5; board(c, 5); return `Nuevo objetivo: ${lcFirst(objOf(c, nt))}. El palco sueña.`; }
        board(c, -6); return 'La junta toma nota de tu prudencia. No le ha gustado.';
      }
      if (choice === 'aceptar') { c.board.target = nt; money(c, -Number(ev.data.cut), 'Recorte presupuestario'); board(c, 3); return `Objetivo rebajado a ${lcFirst(objOf(c, nt))}, con recorte incluido.`; }
      board(c, -2); moraleAll(c, 3); return 'Mantienes el reto. El vestuario agradece la confianza.';
    },
  },
  {
    id: 'presion_financiera', news: 'finanzas', cooldown: 8,
    headlines: () => ({ pagar: 'El club salda el pago extraordinario con su caja', prestamo: 'El club pide un préstamo para tapar el agujero', recortes: 'Tijeretazo en el cuerpo técnico para cuadrar las cuentas' }),
    weight: (c) => (c.md < 3 || c.balance >= finances(c).budget ? 0 : c.balance < 2_000_000 ? 1.2 : 0.7),
    create(c, rng) {
      const cost = roundMoney(Math.max(400_000, finances(c).budget * rng.float(0.06, 0.12)));
      const reason = rng.pick([
        'Una inspección obliga a reparar de urgencia la cubierta de la grada norte',
        'Hacienda reclama una deuda pendiente de temporadas anteriores',
        'El sistema de drenaje del césped ha colapsado tras las lluvias',
        'Un litigio con un antiguo patrocinador se resuelve en contra del club',
      ]);
      const loan = roundMoney((cost * 1.3) / 8);
      return {
        kicker: 'Finanzas · Urgente',
        ...vary(c, 'presion_financiera', [
          { title: 'Golpe a las cuentas', body: `${reason}. El club debe afrontar un pago de ${fmtMoney(cost)} de forma inmediata. El director financiero te presenta tres salidas.` },
          { title: 'Un agujero inesperado en la caja', body: `${reason}: hay que pagar ${fmtMoney(cost)} ya. El director financiero entra en tu despacho con tres salidas sobre la mesa.` },
          { title: 'Pago urgente en el club', body: `Malas noticias desde las oficinas. ${reason}, y la factura asciende a ${fmtMoney(cost)}. Hay tres maneras de afrontarla.` },
        ]),
        data: { cost, loan },
        choices: [
          { id: 'pagar', label: 'Pagar de la caja', desc: 'Sin hipotecas: se paga y se olvida.', effects: [neg(`−${fmtMoney(cost)}`)] },
          { id: 'prestamo', label: 'Pedir un préstamo', desc: 'La caja no se toca hoy; se paga con intereses.', effects: [pos('Caja intacta hoy'), neg(`−${fmtMoney(loan)} por jornada durante 8 jornadas`)] },
          { id: 'recortes', label: 'Recortar el cuerpo técnico', desc: 'Menos fisios y preparadores el resto de la temporada.', effects: [neg(`−${fmtMoney(cost * 0.4)}`), neg('Peor recuperación física'), neg('Vestuario −3')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'pagar' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      const cost = Number(ev.data.cost);
      if (choice === 'pagar') { money(c, -cost, 'Pago extraordinario'); return 'Pago realizado. Las cuentas sufren, pero el club queda limpio.'; }
      if (choice === 'prestamo') { c.mods.loanPerMd += Number(ev.data.loan); c.mods.loanLeft = 8; return `Préstamo firmado: ${fmtMoney(Number(ev.data.loan))} por jornada durante las próximas 8.`; }
      money(c, -roundMoney(cost * 0.4), 'Pago extraordinario (recortes)');
      c.mods.staffCuts = true;
      moraleAll(c, -3);
      return 'Recortes aplicados. Los jugadores notan la falta de medios en el día a día.';
    },
  },
  {
    id: 'joven_explota', news: 'cantera', cooldown: 7,
    headlines: (_c, _ev, who) => ({ renovar: `El club blinda a ${who} con un contrato largo`, escaparate: `La cotización de ${who} se dispara`, calma: `${who} sigue trabajando en silencio` }),
    weight: (c) => (squad(c).some((p) => p.age <= 21 && p.pot - p.ovr >= 5) ? 0.45 : 0),
    create(c, rng) {
      const p = rng.weighted(squad(c).filter((x) => x.age <= 21 && x.pot - x.ovr >= 5), (x) => x.pot - x.ovr);
      const gain = Math.min(rng.int(3, 5), p.pot - p.ovr + 2);
      const newWage = roundMoney(Math.max(p.wage, baseWage(p.ovr + gain, p.age)) * 1.4);
      return {
        kicker: 'Cantera · Revelación', playerId: p.id,
        ...vary(c, 'joven_explota', [
          { title: `El estirón de ${p.name}`, body: `Los técnicos no dan crédito: ${p.name} (${p.age} años) ha dado un salto enorme en las últimas semanas. Su media sube de ${p.ovr} a ${p.ovr + gain}. Los ojeadores rivales ya lo han detectado.` },
          { title: `${p.name} se dispara`, body: `En los entrenamientos ${p.name} (${p.age} años) parece otro jugador: pasa de ${p.ovr} a ${p.ovr + gain} de media en pocas semanas. Y no eres el único que lo ha visto: los ojeadores rivales ya toman nota.` },
          { title: `Nadie esperaba esto de ${p.name}`, body: `${p.name} tiene ${p.age} años y un salto que nadie vio venir: de ${p.ovr} a ${p.ovr + gain} de media. Los rivales ya preguntan por él.` },
        ]),
        data: { gain, newWage },
        choices: [
          { id: 'renovar', label: 'Blindarlo con un contrato largo', desc: 'Cinco años y un sueldo acorde a su nuevo nivel.', effects: [neg(`Salario → ${fmtMoney(newWage)}/año`), pos('Contrato de 5 años'), pos('Moral +10')] },
          { id: 'escaparate', label: 'Dejar que suba su cotización', desc: 'Que hablen de él. Llegarán ofertas.', effects: [pos('Llegará una oferta importante'), pos('Moral +3')] },
          { id: 'calma', label: 'Mantener los pies en el suelo', desc: 'Trabajo, humildad y nada de focos.', effects: [pos('Potencial +2'), neg('Moral −3')] },
        ],
      };
    },
    resolve(c, ev, choice, rng) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      p.ovr += Number(ev.data.gain);
      p.pot = Math.max(p.pot, p.ovr);
      if (choice === 'renovar') { p.wage = Number(ev.data.newWage); p.contract = 5; moraleOne(p, 10); return `${p.name} firma hasta dentro de cinco temporadas. Una joya protegida.`; }
      if (choice === 'escaparate') { moraleOne(p, 3); const o = maybeIncomingOffer(c, rng, true, p.id, rng.float(1.15, 1.35)); return o ? `El nombre de ${p.name} ya circula por media Europa: el ${o.fromClub} ofrece ${fmtMoney(o.amount)}.` : `Ya había una oferta por ${p.name} sobre la mesa: revísala en Fichajes.`; }
      p.pot = Math.min(95, p.pot + 2); moraleOne(p, -3);
      return `${p.name} sigue trabajando en silencio. El cuerpo técnico confía en su techo.`;
    },
  },
  {
    id: 'amistoso', news: 'cronica', cooldown: 9,
    headlines: (c, ev) => { const r = club(c, String(ev.data.rival)).name; return { titulares: `Los titulares se miden al ${r} en un amistoso`, suplentes: `Los menos habituales tienen minutos ante el ${r}`, rechazar: `El míster declina el amistoso con el ${r}` }; },
    weight: (c) => (c.md >= 3 && c.md <= totalMatchdays(c) - 2 ? 0.6 : 0),
    create(c, rng) {
      const rival = rng.pick(c.clubs.filter((x) => x.id !== c.clubId));
      const gate = roundMoney(finances(c).gate * 0.6);
      return {
        kicker: 'Club · Amistoso',
        ...vary(c, 'amistoso', [
          { title: `El ${rival.name} propone un amistoso`, body: `Aprovechando el parón, el ${rival.name} os invita a un amistoso en ${rival.stadium}. Taquilla a repartir y minutos para quien los necesite, pero también riesgo de lesiones y desgaste.` },
          { title: `Invitación del ${rival.name} para el parón`, body: `El ${rival.name} llama para jugar un amistoso en ${rival.stadium} durante el parón. Hay taquilla para repartir y minutos para quien los pida, pero también piernas cansadas y riesgo de lesión.` },
        ]),
        data: { rival: rival.id, gate },
        choices: [
          { id: 'titulares', label: 'Aceptar con los titulares', desc: 'Partido de verdad: ritmo y orgullo en juego.', effects: [pos(fmtMoney(gate, true)), neg('Titulares −12 de físico'), neg('Riesgo de lesión'), pos('Ganar refuerza la moral')] },
          { id: 'suplentes', label: 'Aceptar con suplentes y canteranos', desc: 'Minutos para los que menos juegan.', effects: [pos(fmtMoney(gate * 0.6, true)), pos('Suplentes moral +6'), pos('Los jóvenes pueden mejorar')] },
          { id: 'rechazar', label: 'Rechazar: el calendario manda', desc: 'Descanso para toda la plantilla.', effects: [pos('Toda la plantilla +6 de físico')] },
        ],
      };
    },
    resolve(c, ev, choice, rng) {
      const cl = userClub(c);
      const gate = Number(ev.data.gate);
      if (choice === 'titulares') {
        ensureLineup(c);
        const rival = club(c, String(ev.data.rival));
        const res = simulateMatch(
          buildSheet(cl, c.lineup, cl.formation, cl.approach),
          buildSheet(rival, autoLineup(rival.squad, rival.formation), rival.formation, aiApproach(rival, rival.base, cl.base, true, rng)),
          rng, { season: c.season, md: c.md, fixtureId: `amistoso-${ev.id}`, neutral: true, friendly: true },
        );
        money(c, gate, `Amistoso vs ${rival.name}`);
        for (const id of c.lineup) { const p = findP(c, id ?? undefined); if (p) p.fitness = clamp(p.fitness - 12, 30, 100); }
        const injured = res.events.filter((e) => e.type === 'lesion' && res.lineups.home.includes(e.playerId!));
        for (const e of injured) { const p = findP(c, e.playerId); if (p) p.out = { kind: 'lesion', matches: e.matches ?? 1 }; }
        const won = res.hg > res.ag, lost = res.hg < res.ag;
        moraleAll(c, won ? 3 : lost ? -2 : 0);
        ensureLineup(c);
        const scorers = res.events.filter((e) => e.type === 'gol' && e.side === 'home').map((e) => e.player);
        return `Amistoso: ${cl.name} ${res.hg}-${res.ag} ${rival.name}.${scorers.length ? ` Goles de ${scorers.join(', ')}.` : ''}${injured.length ? ` Mala noticia: ${injured.map((e) => e.player).join(' y ')} se lesiona.` : ''}`;
      }
      if (choice === 'suplentes') {
        money(c, roundMoney(gate * 0.6), 'Amistoso (suplentes)');
        const improved: string[] = [];
        for (const p of cl.squad) {
          if (c.lineup.includes(p.id)) continue;
          moraleOne(p, 6);
          if (p.age <= 21 && p.ovr < p.pot && rng.chance(0.5)) { p.ovr++; improved.push(p.name); }
        }
        return `Los menos habituales disfrutan de minutos.${improved.length ? ` Progresan: ${improved.join(', ')}.` : ''}`;
      }
      for (const p of cl.squad) p.fitness = clamp(p.fitness + 6, 0, 100);
      return 'La plantilla agradece unos días extra de descanso.';
    },
  },
  {
    id: 'aficion_critica', news: 'prensa', cooldown: 6,
    headlines: (_c, ev) => ({ ceder: `El míster escucha a la grada y apuesta por un estilo ${APPROACHES[ev.data.to as 'ofensivo'].label.toLowerCase()}`, defender: 'El míster defiende su plan ante la protesta', prometer: 'El míster promete a la grada una reacción inmediata', puertas: 'El equipo abre sus puertas a la afición' }),
    weight: (c) => (lastResults(c, 1)[0] === 'L' ? (c.stats.streak <= -2 ? 2 : 0.8) : 0),
    create(c) {
      const cl = userClub(c);
      const off = cl.approach === 'ofensivo';
      return {
        kicker: 'Afición · Protesta',
        ...vary(c, 'aficion_critica', [
          { title: 'La grada estalla contra el planteamiento', body: `Pitos y pañuelos tras la última derrota. La afición considera que el planteamiento ${APPROACHES[cl.approach].label.toLowerCase()} ${off ? 'deja al equipo desnudo atrás' : 'es demasiado conservador'} y exige un cambio. Las peñas han convocado una protesta a las puertas de ${cl.stadium}.` },
          { title: `Pitos y pañuelos en ${cl.stadium}`, body: `La derrota deja la grada en pie de guerra. Para las peñas, el estilo ${APPROACHES[cl.approach].label.toLowerCase()} ${off ? 'deja al equipo vendido atrás' : 'es demasiado timorato'}, y han convocado una protesta frente a ${cl.stadium}.` },
          { title: 'La afición pide otro fútbol', body: `Tras la derrota, la grada no se calla: el planteamiento ${APPROACHES[cl.approach].label.toLowerCase()} ${off ? 'deja demasiados huecos atrás' : 'no da para ganar'}. Las peñas se concentrarán a las puertas de ${cl.stadium}.` },
        ]),
        data: { to: off ? 'equilibrado' : 'ofensivo' },
        choices: [
          { id: 'ceder', label: off ? 'Pasar a un estilo equilibrado' : 'Cambiar a un estilo ofensivo', desc: 'Escuchas a la grada y cambias el plan.', effects: [neu(`Táctica → ${APPROACHES[off ? 'equilibrado' : 'ofensivo'].label}`), pos('Afición +8'), pos('Junta +2')] },
          { id: 'defender', label: 'Defender tu plan en rueda de prensa', desc: 'Convicción ante todo.', effects: [neg('Afición −5'), pos('Vestuario +4')] },
          { id: 'prometer', label: 'Prometer una reacción', desc: '«Sacaremos al menos 4 puntos en las próximas 2 jornadas.»', effects: [promiseTag('4 puntos en 2 jornadas (ante la afición)'), pos(`Afición +${trusted(c, 6)}${trustNote(c)}`)] },
          { id: 'puertas', label: 'Abrir un entrenamiento a la afición', desc: 'Acercar al equipo a su gente.', effects: [neg('−100 K€'), pos('Afición +10'), pos('Vestuario +2')] },
        ],
      };
    },
    check: (c, _ev, choice) => (choice === 'puertas' ? needCash(c, 100_000) : choice === 'prometer' ? promiseBlocker(c, 'points_target', 'aficion') : null),
    resolve(c, ev, choice) {
      if (choice === 'prometer') { promisePoints(c, 'aficion', ev.def); fans(c, trusted(c, 6)); return 'Lo prometes ante las peñas: 4 puntos en las dos próximas jornadas. La grada lo apunta.'; }
      if (choice === 'ceder') { userClub(c).approach = ev.data.to as 'ofensivo' | 'equilibrado'; fans(c, 8); board(c, 2); return `Cambio de rumbo: el equipo jugará en clave ${APPROACHES[ev.data.to as 'ofensivo'].label.toLowerCase()}.`; }
      if (choice === 'defender') { fans(c, -5); moraleAll(c, 4); return 'El vestuario se siente protegido; la grada, menos escuchada.'; }
      money(c, -100_000, 'Entrenamiento a puertas abiertas'); fans(c, 10); moraleAll(c, 2);
      return 'Miles de aficionados en el entrenamiento. Las aguas vuelven a su cauce.';
    },
  },
  {
    id: 'rueda_prensa', news: 'prensa', cooldown: 8,
    headlines: (c, ev) => { const r = club(c, String(ev.data.opp)).name; return { confiado: `«Vamos a ganar»: el míster sube la presión ante el ${r}`, prudente: `El míster elige la prudencia antes de medirse al ${r}`, provocar: `El míster lanza un dardo al ${r}`, prometer: 'El míster se compromete ante la junta: cuatro puntos en dos jornadas' }; },
    weight(c) {
      const f = nextFixture(c);
      if (!f) return 0;
      const opp = f.home === c.clubId ? f.away : f.home;
      return positionOf(c, opp) <= 3 || Math.abs(c.stats.streak) >= 3 ? 1.3 : 0.4;
    },
    create(c) {
      const f = nextFixture(c)!;
      const home = f.home === c.clubId;
      const opp = club(c, home ? f.away : f.home);
      const oppPos = positionOf(c, opp.id);
      const s = c.stats.streak;
      const q = s <= -2
        ? `¿Se siente cuestionado tras ${-s} derrotas seguidas? ¿Qué le dice a la afición antes de ${home ? 'recibir' : 'visitar'} al ${opp.name}?`
        : s >= 3
          ? `Llevan ${s} victorias seguidas. ¿Es ${userClub(c).name} candidato a algo más que «${lcFirst(objectiveText(c))}»?`
          : vary(c, 'rueda_pregunta', [`El próximo rival es el ${opp.name}, ${oppPos}º en la tabla. ¿Qué partido espera?`, `¿Cómo ve al ${opp.name}, que llega ${oppPos}º?`, `El ${opp.name} es ${oppPos}º. ¿Es un partido trampa?`]);
      const pressing = c.stats.streak <= -1 || positionOf(c) > c.board.target;
      return {
        kicker: 'Prensa · Previa',
        ...vary(c, 'rueda_prensa', [
          { title: 'Rueda de prensa previa', body: `Sala de prensa llena antes de ${home ? 'recibir' : 'visitar'} al ${opp.name}. La pregunta que abre la comparecencia: «${q}»` },
          { title: `Micrófonos antes del ${opp.name}`, body: `Antes de ${home ? 'recibir' : 'visitar'} al ${opp.name}, la sala de prensa se llena. La primera pregunta no tarda: «${q}»` },
          { title: 'La sala de prensa espera', body: `Cámaras, grabadoras y una pregunta incómoda antes de ${home ? 'recibir' : 'visitar'} al ${opp.name}: «${q}»` },
        ]),
        data: { opp: opp.id, question: q },
        choices: [
          { id: 'confiado', label: 'Respuesta ambiciosa: «Vamos a ganar»', desc: 'Subes la presión... y la moral.', effects: [pos('Vestuario +5'), pos('Si ganas: afición +4'), neg('Si pierdes: junta y afición −4')] },
          { id: 'prudente', label: 'Respuesta prudente', desc: 'Partido a partido. Sin titulares.', effects: [pos('Junta +1')] },
          { id: 'provocar', label: 'Lanzar un dardo al rival', desc: 'La grada lo adorará. El rival, no.', effects: [pos('Afición +6 · Vestuario +2'), neg(`${opp.name} más motivado (+2 de nivel)`)] },
          ...(pressing ? [{ id: 'prometer', label: 'Comprometerse ante la junta', desc: '«Sacaremos al menos 4 puntos en las próximas 2 jornadas.»', effects: [promiseTag('4 puntos en 2 jornadas (ante la junta)'), pos(`Junta +${trusted(c, 4)}${trustNote(c)}`)] }] : []),
        ],
      };
    },
    check: (c, _ev, choice) => (choice === 'prometer' ? promiseBlocker(c, 'points_target', 'junta') : null),
    resolve(c, ev, choice) {
      if (choice === 'prometer') { promisePoints(c, 'junta', ev.def); board(c, trusted(c, 4)); return '«4 puntos en las dos próximas». El palco ha tomado nota de cada palabra.'; }
      if (choice === 'confiado') { moraleAll(c, 5); c.mods.pressBold = true; return '«Vamos a ganar». El titular ya está en todas las portadas.'; }
      if (choice === 'prudente') { board(c, 1); return 'Comparecencia sin sobresaltos. Nadie podrá usar tus palabras en tu contra.'; }
      fans(c, 6); moraleAll(c, 2); c.mods.oppBoost = 2;
      return `Tus palabras incendian la previa: el ${club(c, String(ev.data.opp)).name} sale con la escopeta cargada.`;
    },
  },
  {
    id: 'quiere_salir', news: 'vestuario', cooldown: 5,
    headlines: (_c, _ev, who) => ({ minutos: `El míster promete protagonismo a ${who}`, vender: `El club abre la puerta a ${who}`, convencer: `${who} se queda tras recibir una mejora`, ignorar: `El club ignora la petición de ${who}` }),
    weight: (c) => (squad(c).some((p) => p.morale < 32 && p.personality !== 'leal') ? 1.5 : 0),
    create(c, rng) {
      const p = rng.pick(squad(c).filter((x) => x.morale < 32 && x.personality !== 'leal'));
      return {
        kicker: 'Vestuario · Conflicto', playerId: p.id,
        ...vary(c, 'quiere_salir', [
          { title: `${p.name} quiere marcharse`, body: `${p.name} ha comunicado al club que no está contento (moral ${p.morale}/100) y pide salir. Su entorno asegura que no renovará si nada cambia, y su malestar empieza a notarse en los entrenamientos.` },
          { title: `${p.name} pide salir`, body: `${p.name} ha pedido una reunión para decirte que quiere irse (moral ${p.morale}/100). Su entorno insiste en que no renovará si nada cambia, y en los entrenamientos ya se le nota.` },
          { title: `${p.name} da un portazo`, body: `El malestar de ${p.name} ya es público (moral ${p.morale}/100): quiere salir y su entorno avisa de que no renovará si nada cambia.` },
        ]),
        data: { raise: roundMoney(p.wage * 1.25) },
        choices: [
          ...(!c.lineup.includes(p.id) ? [{ id: 'minutos', label: 'Prometerle protagonismo', desc: 'Titular en 2 de los próximos 3 partidos. Si no cumples, se irá peor de lo que vino.', effects: [promiseTag('Titular en 2 de las próximas 3 jornadas'), pos(`Moral +${trusted(c, 15)}${trustNote(c)}`)] }] : []),
          { id: 'vender', label: 'Abrirle la puerta', desc: 'Que su agente busque destino.', effects: [neu('Llegará una oferta (≈90% de su valor)'), pos('Moral +5')] },
          { id: 'convencer', label: 'Convencerle con una mejora', desc: 'Un aumento de sueldo para recuperar su sonrisa.', effects: [neg(`Salario +25% (${fmtMoney(roundMoney(p.wage * 1.25))}/año)`), pos('Moral +25')] },
          { id: 'ignorar', label: 'Ignorar la petición', desc: 'Tiene contrato. Que cumpla.', effects: [neg('Moral −10'), neg('Vestuario −3')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'minutos' ? promiseBlocker(c, 'playing_time', String(ev.playerId)) : null),
    resolve(c, ev, choice, rng) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'minutos') { promisePlayingTime(c, p, ev.def); moraleOne(p, trusted(c, 15)); return `${p.name} se queda con tu palabra: titular en 2 de los próximos 3 partidos.`; }
      if (choice === 'vender') { moraleOne(p, 5); const o = maybeIncomingOffer(c, rng, true, p.id, 0.9); return o ? `${p.name} queda transferible: el ${o.fromClub} ofrece ${fmtMoney(o.amount)}.` : `${p.name} queda transferible. Ya tenía una oferta pendiente: revísala en Fichajes.`; }
      if (choice === 'convencer') { p.wage = Number(ev.data.raise); moraleOne(p, 25); return `${p.name} acepta la mejora y promete dejarse la piel.`; }
      moraleOne(p, -10); moraleAll(c, -3);
      return `${p.name} se encierra en sí mismo. El ambiente se enrarece.`;
    },
  },
  {
    id: 'lesion_entreno', news: 'vestuario', cooldown: 6,
    headlines: (_c, ev, who) => ({ tratamiento: `${who} acelera su vuelta con un tratamiento de choque`, paciencia: `${who} estará ${ev.data.matches} partidos de baja` }),
    weight: (c) => (c.md >= 2 ? 0.45 : 0),
    create(c, rng) {
      const options = c.lineup.map((id) => findP(c, id ?? undefined)).filter((p): p is Player => !!p && p.pos !== 'POR' && !p.out);
      if (!options.length) return null;
      const p = rng.pick(options);
      const matches = rng.int(3, 5);
      return {
        kicker: 'Servicios médicos · Baja', playerId: p.id,
        ...vary(c, 'lesion_entreno', [
          { title: `Lesión de ${p.name} en el entrenamiento`, body: `${p.name} se ha retirado cojeando de la sesión de hoy. Los médicos estiman una baja de ${matches} partidos. Existe la opción de un tratamiento intensivo: caro y con riesgo de recaída.` },
          { title: `${p.name}, tocado en la sesión`, body: `Mala noticia en la ciudad deportiva: ${p.name} se marcha cojeando. Los médicos hablan de ${matches} partidos fuera, aunque hay un tratamiento intensivo que lo acortaría: caro y con riesgo de recaída.` },
        ]),
        data: { matches },
        choices: [
          { id: 'tratamiento', label: 'Tratamiento intensivo', desc: 'Volverá antes... si todo sale bien.', effects: [neg('−150 K€'), pos('Baja de 1 partido'), neg('30% de riesgo de recaída')] },
          { id: 'paciencia', label: 'Respetar los plazos', desc: 'Sin riesgos con la salud del jugador.', effects: [neg(`Baja de ${matches} partidos`), pos('Moral +3')] },
        ],
      };
    },
    check: (c, _ev, choice) => (choice === 'tratamiento' ? needCash(c, 150_000) : null),
    resolve(c, ev, choice, rng) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      const n = Number(ev.data.matches);
      let msg: string;
      if (choice === 'tratamiento') {
        money(c, -150_000, `Tratamiento médico: ${p.name}`);
        const relapse = rng.chance(0.3);
        p.out = { kind: 'lesion', matches: relapse ? n + 1 : 1 };
        msg = relapse ? `El tratamiento sale mal: ${p.name} recae y estará ${n + 1} partidos fuera.` : `Éxito médico: ${p.name} solo se perderá un partido.`;
      } else {
        p.out = { kind: 'lesion', matches: n };
        moraleOne(p, 3);
        msg = `${p.name} seguirá los plazos: ${n} partidos de baja.`;
      }
      ensureLineup(c);
      return msg;
    },
  },
  {
    id: 'patrocinador', news: 'finanzas', cooldown: 99,
    headlines: (c) => ({ aceptar: 'El club firma un patrocinio con letra pequeña', naming: `${userClub(c).stadium} vende su nombre a un patrocinador`, rechazar: 'El club rechaza el patrocinio y apuesta por la estabilidad' }),
    weight: (c) => (c.md >= 2 && c.md <= 10 && !c.mods.sponsorClause ? 0.5 : 0),
    create(c) {
      const amount = roundMoney(finances(c).sponsor * 0.25);
      const penalty = roundMoney(amount * 1.5);
      return {
        kicker: 'Club · Patrocinio',
        ...vary(c, 'patrocinador', [
          { title: 'Oferta de patrocinio con letra pequeña', body: `Una cadena de supermercados quiere aparecer en la camiseta y adelanta ${fmtMoney(amount)}. La letra pequeña: si no cumples el objetivo de la junta, el club deberá devolver ${fmtMoney(penalty)}. También hay una propuesta para vender el nombre del estadio.` },
          { title: 'Un patrocinador con condiciones', body: `Una cadena de supermercados quiere su logo en la camiseta y adelanta ${fmtMoney(amount)}. Pero hay trampa: si no cumples el objetivo de la junta, el club devolverá ${fmtMoney(penalty)}. Sobre la mesa hay otra idea: vender el nombre del estadio.` },
        ]),
        data: { amount, penalty },
        choices: [
          { id: 'aceptar', label: 'Aceptar con cláusula', desc: 'Dinero ahora, presión después.', effects: [pos(fmtMoney(amount, true)), neg(`−${fmtMoney(penalty)} si no cumples el objetivo`)] },
          { id: 'naming', label: 'Vender el nombre del estadio', desc: 'Mucho dinero ahora. La grada no lo perdona y es para siempre.', effects: [pos(fmtMoney(amount * 1.6, true)), neg('Afición −10'), neg('Taquilla −10% el resto de la carrera')] },
          { id: 'rechazar', label: 'Mantener el contrato actual', desc: 'Estabilidad.', effects: [pos('Junta +2')] },
        ],
      };
    },
    check: (c, _ev, choice) => (choice === 'naming' && c.mods.stadiumNamed ? 'El estadio ya tiene nombre comercial' : null),
    resolve(c, ev, choice) {
      const amount = Number(ev.data.amount);
      if (choice === 'aceptar') { money(c, amount, 'Patrocinio (con cláusula)'); c.mods.sponsorClause = Number(ev.data.penalty); return 'Contrato firmado. Ahora toca cumplir.'; }
      if (choice === 'naming') { money(c, roundMoney(amount * 1.6), 'Naming del estadio'); fans(c, -10); c.mods.stadiumNamed = true; return `${userClub(c).stadium} tendrá apellido comercial. En la grada ya hay pancartas en contra.`; }
      board(c, 2); return 'La junta valora la estabilidad.';
    },
  },

  // ——— Vestuario y personalidades ———
  {
    id: 'filtracion', news: 'vestuario', cooldown: 12,
    weight: (c) => (c.md >= 4 ? 0.5 : 0),
    headlines: () => ({ investigar: 'El míster busca al topo del vestuario', proteger: 'El míster cierra filas tras la filtración', desmentir: 'El míster desmiente la filtración ante la prensa' }),
    create(c) {
      return {
        kicker: 'Vestuario · Filtración',
        ...vary(c, 'filtracion', [
          { title: 'Tu charla táctica, en la portada de un diario', body: 'La charla previa al último partido aparece palabra por palabra en la prensa: alineación, consignas y hasta tus reproches. Alguien del vestuario habla más de la cuenta.' },
          { title: 'Un topo en el vestuario', body: 'Alineación, consignas y hasta tus broncas del descanso: la charla del último partido sale publicada palabra por palabra. Alguien de dentro está hablando.' },
        ]),
        data: {},
        choices: [
          { id: 'investigar', label: 'Buscar al topo', desc: 'Móviles fuera y cero confianza hasta que aparezca.', effects: [neg('Vestuario −4'), pos('Junta +3')] },
          { id: 'proteger', label: 'Cerrar filas', desc: 'El grupo es lo primero: no habrá caza de brujas.', effects: [pos('Vestuario +3'), neg('Junta −2')] },
          { id: 'desmentir', label: 'Desmentirlo en público', desc: 'Lo niegas todo y señalas a la prensa.', effects: [pos('Afición +3'), neg('Junta −1')] },
        ],
      };
    },
    resolve(c, _ev, choice) {
      if (choice === 'investigar') { moraleAll(c, -4); board(c, 3); return 'Nadie confiesa, pero el mensaje está claro: lo que se dice dentro, se queda dentro.'; }
      if (choice === 'proteger') { moraleAll(c, 3); board(c, -2); return 'El vestuario agradece que no busques culpables. En el palco esperaban mano dura.'; }
      fans(c, 3); board(c, -1);
      return 'La grada compra tu versión; la junta sabe que la filtración existió.';
    },
  },
  {
    id: 'pelea_entreno', news: 'vestuario', cooldown: 10,
    weight: (c) => (c.md >= 3 && starters(c).length >= 2 ? 0.5 : 0),
    headlines: (_c, ev) => ({ sancionar: `El míster aparta a ${ev.data.a} y ${ev.data.b} tras la pelea`, mediar: `${ev.data.a} y ${ev.data.b} firman la paz`, multar: `Multa ejemplar para ${ev.data.a} y ${ev.data.b}` }),
    create(c, rng) {
      const [a, b] = rng.shuffle(starters(c)).slice(0, 2);
      const fine = roundMoney(Math.max(20_000, (a.wage + b.wage) * 0.05));
      return {
        kicker: 'Vestuario · Conflicto', playerId: a.id,
        ...vary(c, 'pelea_entreno', [
          { title: `${a.name} y ${b.name} llegan a las manos`, body: `Un balón dividido en el entrenamiento acaba en empujones y algo más entre ${a.name} y ${b.name}, dos titulares. El vestuario mira al banquillo antes del próximo partido.` },
          { title: `Tangana entre ${a.name} y ${b.name}`, body: `Lo que empezó como una entrada fuerte termina con ${a.name} y ${b.name} separados por medio vestuario. Los dos son titulares y todos esperan a ver qué haces.` },
        ]),
        data: { aId: a.id, bId: b.id, a: a.name, b: b.name, fine },
        choices: [
          { id: 'sancionar', label: 'Apartarlos un partido', desc: 'Disciplina por encima de todo, aunque cueste puntos.', effects: [neg('Ambos fuera 1 partido'), neg('Su moral −8'), pos('Junta +3')] },
          { id: 'mediar', label: 'Sentarlos a hablar', desc: 'Una conversación larga en el despacho. Puede que no baste.', effects: [pos('Su moral +4'), neg('35%: siguen tensos (peor forma)')] },
          { id: 'multar', label: 'Multa económica', desc: 'Que les duela en el bolsillo, no en el once.', effects: [pos(fmtMoney(fine, true)), neg('Su moral −10')] },
        ],
      };
    },
    resolve(c, ev, choice, rng) {
      const pair = [findP(c, ev.data.aId), findP(c, ev.data.bId)].filter((p): p is Player => !!p);
      if (!pair.length) return 'Los implicados ya no están en el club.';
      if (choice === 'sancionar') {
        for (const p of pair) { p.out = { kind: 'sancion', matches: 1 }; moraleOne(p, -8); }
        board(c, 3); ensureLineup(c);
        return `${ev.data.a} y ${ev.data.b} verán el próximo partido desde la grada.`;
      }
      if (choice === 'mediar') {
        for (const p of pair) moraleOne(p, 4);
        if (rng.chance(0.35)) { for (const p of pair) p.form = clamp(p.form - 0.4, 4, 9.5); return 'Se dan la mano delante de todos, pero en el campo ni se miran.'; }
        return 'Abrazo en el centro del campo: asunto cerrado.';
      }
      money(c, Number(ev.data.fine), 'Multas internas');
      for (const p of pair) moraleOne(p, -10);
      return 'Multa para los dos. Jugarán, pero con la cara larga.';
    },
  },
  {
    id: 'fiesta_nocturna', news: 'vestuario', cooldown: 10,
    weight: (c) => (lastResults(c, 1)[0] === 'L' ? 0.55 : 0),
    headlines: (_c, _ev, who) => ({ apartar: `El míster aparta a ${who} tras su noche de fiesta`, tapar: `El club protege a ${who} tras la polémica nocturna`, multa: `${who}, multado tras su noche de fiesta` }),
    create(c) {
      const p = [...squad(c)].filter((x) => !x.out).sort((a, b) => b.ovr - a.ovr)[0];
      if (!p) return null;
      const fine = roundMoney(Math.max(25_000, p.wage * 0.1));
      return {
        kicker: 'Vestuario · Polémica', playerId: p.id,
        ...vary(c, 'fiesta_nocturna', [
          { title: `${p.name}, cazado de fiesta tras la derrota`, body: `Unas fotos de ${p.name} de madrugada en una discoteca, horas después de perder, corren por las redes. La grada está que arde y la prensa espera tu reacción.` },
          { title: `Las fotos de ${p.name} que incendian la grada`, body: `Horas después de la derrota, ${p.name} aparece en las redes de madrugada en una discoteca. La afición pide explicaciones y la prensa espera tu reacción.` },
        ]),
        data: { fine },
        choices: [
          { id: 'apartar', label: 'Apartarlo dos partidos', desc: 'Mensaje claro, aunque pierdas a tu mejor jugador.', effects: [neg('Fuera 2 partidos · su moral −15'), pos('Junta +4 · Afición +2')] },
          { id: 'tapar', label: 'Taparlo ante la prensa', desc: '«Fue una cena de equipo». Si sale la verdad, saldrá caro.', effects: [pos('Su moral +6'), neg('40%: se sabe (Junta −6, Afición −4)')] },
          { id: 'multa', label: 'Multa y a jugar', desc: 'Castigo en privado, sin perderlo en el campo.', effects: [pos(fmtMoney(fine, true)), neg('Su moral −8'), pos('Junta +2')] },
        ],
      };
    },
    resolve(c, ev, choice, rng) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'apartar') { p.out = { kind: 'sancion', matches: 2 }; moraleOne(p, -15); board(c, 4); fans(c, 2); ensureLineup(c); return `${p.name} se queda fuera dos partidos. El vestuario toma nota.`; }
      if (choice === 'tapar') {
        moraleOne(p, 6);
        if (rng.chance(0.4)) { board(c, -6); fans(c, -4); return `La versión oficial dura dos días: sale un vídeo de ${p.name} y el club queda retratado.`; }
        return `La historia se apaga sola. ${p.name} te debe una.`;
      }
      money(c, Number(ev.data.fine), `Multa a ${p.name}`); moraleOne(p, -8); board(c, 2);
      return `${p.name} paga la multa y pide perdón en el vestuario.`;
    },
  },
  {
    id: 'virus', news: 'vestuario', cooldown: 14,
    weight: (c) => (c.md >= 2 && starters(c).length >= 3 ? 0.35 : 0),
    headlines: () => ({ aislar: 'El club aísla a los afectados por el virus', forzar: 'Tres tocados por el virus llegarán al partido', descanso: 'El virus deja tres bajas en el vestuario' }),
    create(c, rng) {
      const sick = rng.shuffle(starters(c)).slice(0, 3);
      const names = sick.map((p) => p.name).join(', ');
      const cost = 120_000;
      return {
        kicker: 'Servicios médicos · Brote',
        ...vary(c, 'virus', [
          { title: 'Un virus tumba a medio vestuario', body: `Una intoxicación en la concentración deja a ${names} con fiebre y sin fuerzas. Si juegan, lo harán a medio gas.` },
          { title: 'Brote de fiebre en la concentración', body: `${names} pasan la noche con fiebre tras una intoxicación en la concentración. Si juegan, será a medio gas.` },
        ]),
        data: { ids: sick.map((p) => p.id).join(','), names, cost },
        choices: [
          { id: 'aislar', label: 'Aislarlos y tratarlos', desc: 'Médicos extra y habitaciones separadas.', effects: [neg(`−${fmtMoney(cost)}`), pos('Llegan al 75% de físico')] },
          { id: 'forzar', label: 'Que jueguen igual', desc: 'Ellos quieren estar. El cuerpo dirá otra cosa.', effects: [neg('Físico al 50%'), pos('Su moral +3')] },
          { id: 'descanso', label: 'Descanso total', desc: 'Una jornada fuera y vuelven casi como nuevos.', effects: [neg('Fuera 1 partido'), pos('Vuelven al 90%')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'aislar' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      const sick = String(ev.data.ids).split(',').map((id) => findP(c, id)).filter((p): p is Player => !!p);
      if (!sick.length) return 'Los afectados ya no están en el club.';
      if (choice === 'aislar') { money(c, -Number(ev.data.cost), 'Tratamiento del brote vírico'); for (const p of sick) p.fitness = Math.min(p.fitness, 75); return 'Aislados y tratados: llegarán justos, pero llegarán.'; }
      if (choice === 'forzar') { for (const p of sick) { p.fitness = Math.min(p.fitness, 50); moraleOne(p, 3); } return 'Jugarán con lo puesto. Habrá que ver cuánto aguantan.'; }
      for (const p of sick) { p.out = { kind: 'lesion', matches: 1 }; p.fitness = Math.min(p.fitness, 90); }
      ensureLineup(c);
      return `${ev.data.names}: una jornada de descanso.`;
    },
  },

  // ——— Política de club, junta y finanzas ———
  {
    id: 'fondo_inversor', news: 'finanzas', cooldown: 99,
    weight: (c) => (c.md >= 4 && c.md <= 12 ? 0.35 : 0),
    headlines: () => ({ aceptar: 'Un fondo inversor entra en el club y sube la exigencia', rechazar: 'El club rechaza el dinero del fondo inversor' }),
    create(c) {
      const amount = roundMoney(Math.max(1_500_000, finances(c).budget * 0.4));
      const steps = OBJ_STEPS[userDivision(c)];
      const nt = steps[Math.max(0, steps.findIndex((x) => x >= c.board.target) - 1)];
      const harder = nt < c.board.target;
      return {
        kicker: 'Junta directiva · Inversión',
        ...vary(c, 'fondo_inversor', [
          { title: 'Un fondo de inversión llama a la puerta', body: `Un fondo extranjero de origen poco claro ofrece ${fmtMoney(amount)} inmediatos a cambio de un asiento en el consejo. Sus condiciones: resultados ya.` },
          { title: 'Dinero extranjero para el club', body: `Un fondo extranjero, de origen poco claro, pone ${fmtMoney(amount)} sobre la mesa a cambio de un sillón en el consejo. Su única condición: resultados inmediatos.` },
        ]),
        data: { amount, nt },
        choices: [
          { id: 'aceptar', label: 'Aceptar el dinero', desc: 'Caja llena hoy, palco más exigente mañana.', effects: [pos(fmtMoney(amount, true)), neg(harder ? `Objetivo: ${objOf(c, nt)}` : 'Junta −8')] },
          { id: 'rechazar', label: 'Rechazar la oferta', desc: 'El club no se vende a cualquiera.', effects: [neg('Junta −3'), pos('Afición +4')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      if (choice === 'aceptar') {
        money(c, Number(ev.data.amount), 'Inyección del fondo inversor');
        const nt = Number(ev.data.nt);
        if (nt < c.board.target) c.board.target = nt; else board(c, -8);
        return 'El dinero entra en la cuenta. Los nuevos consejeros ya han pedido la primera reunión.';
      }
      board(c, -3); fans(c, 4);
      return 'La grada aplaude que el club no se venda. En el palco hay quien no lo entiende.';
    },
  },
  {
    id: 'ultras', news: 'prensa', cooldown: 10,
    weight: (c) => (c.md >= 3 ? (c.fans < 55 || lastResults(c, 2).every((r) => r === 'L') ? 0.55 : 0.15) : 0),
    headlines: () => ({ dialogar: 'El míster se reúne con las peñas y vuelve la animación', firmeza: 'El club no cede ante la huelga de animación', ceder: 'El club cede ante los ultras' }),
    create(c) {
      const cost = 80_000;
      return {
        kicker: 'Afición · Grada',
        ...vary(c, 'ultras', [
          { title: 'Huelga de animación en la grada', body: `El grupo de animación anuncia silencio total en ${userClub(c).stadium}: ni bombos ni cánticos hasta que el club atienda sus peticiones.` },
          { title: `Silencio en ${userClub(c).stadium}`, body: `Las peñas anuncian que ${userClub(c).stadium} estará en silencio: sin bombos ni cánticos hasta que el club escuche sus peticiones.` },
        ]),
        data: { cost },
        choices: [
          { id: 'dialogar', label: 'Reunirse con las peñas', desc: 'Pagar un local y abrir un canal de diálogo.', effects: [neg(`−${fmtMoney(cost)}`), pos('Afición +6')] },
          { id: 'firmeza', label: 'Mano firme', desc: 'El club no negocia bajo presión.', effects: [neg('Afición −6'), pos('Junta +4')] },
          { id: 'ceder', label: 'Darles lo que piden', desc: 'Paz en la grada, a costa de la imagen del palco.', effects: [pos('Afición +4'), neg('Junta −4')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'dialogar' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      if (choice === 'dialogar') { money(c, -Number(ev.data.cost), 'Local para las peñas'); fans(c, 6); return 'Acuerdo en una tarde: el domingo vuelve el ruido.'; }
      if (choice === 'firmeza') { fans(c, -6); board(c, 4); return 'Silencio en la grada. El palco aplaude tu firmeza; los jugadores echan de menos el aliento.'; }
      fans(c, 4); board(c, -4);
      return 'La grada vuelve a cantar, pero en el consejo te ven blando.';
    },
  },
  {
    id: 'patrocinador_estilo', news: 'finanzas', cooldown: 99,
    weight: (c) => (c.md >= 3 && userClub(c).approach !== 'ofensivo' ? 0.35 : 0),
    headlines: () => ({ ofensivo: 'El patrocinador impone su estilo: el equipo saldrá al ataque', negarse: 'El míster planta cara al patrocinador' }),
    create(c) {
      const amount = roundMoney(Math.max(150_000, finances(c).sponsor * 0.15));
      return {
        kicker: 'Club · Patrocinio',
        ...vary(c, 'patrocinador_estilo', [
          { title: 'El patrocinador quiere espectáculo', body: `El patrocinador principal está harto de partidos sin ocasiones y amenaza con recortar ${fmtMoney(amount)} si el equipo no sale a por los partidos.` },
          { title: 'Ultimátum del patrocinador', body: `El patrocinador principal se queja de partidos sin ocasiones: si el equipo no sale a por los partidos, recortará ${fmtMoney(amount)}.` },
        ]),
        data: { amount },
        choices: [
          { id: 'ofensivo', label: 'Jugar al ataque', desc: 'Estilo ofensivo y una prima del patrocinador.', effects: [neu('Táctica → Ofensivo'), pos(fmtMoney(amount * 0.5, true))] },
          { id: 'negarse', label: 'El fútbol lo decide el míster', desc: 'Pierdes dinero; el vestuario valora tu autoridad.', effects: [neg(`−${fmtMoney(amount)}`), pos('Vestuario +2')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const amount = Number(ev.data.amount);
      if (choice === 'ofensivo') { userClub(c).approach = 'ofensivo'; money(c, roundMoney(amount * 0.5), 'Prima del patrocinador'); return 'Línea adelantada y extremos abiertos: el patrocinador sonríe.'; }
      money(c, -amount, 'Recorte del patrocinador'); moraleAll(c, 2);
      return 'El patrocinador recorta, pero en el vestuario nadie duda de quién manda.';
    },
  },
  {
    id: 'ojeador_joya', news: 'cantera', cooldown: 12,
    weight: (c) => (c.md >= 2 && squad(c).length < MAX_SQUAD ? 0.4 : 0),
    headlines: (_c, ev) => ({ fichar: `El club apuesta a ciegas por una joya de ${ev.data.region}`, pasar: 'El club deja pasar la joya del ojeador' }),
    create(c, rng) {
      const region = rng.pick(['Sudamérica', 'África', 'las categorías regionales']);
      const cost = roundMoney(clamp(finances(c).budget * 0.06, 300_000, 2_500_000));
      return {
        kicker: 'Mercado · Ojeador',
        ...vary(c, 'ojeador_joya', [
          { title: `Tu ojeador jura haber visto una joya en ${region}`, body: `Un juvenil de 18 años que, según tu ojeador, «tiene algo que no se enseña». Solo hay vídeos borrosos y su palabra. Piden ${fmtMoney(cost)} y no esperan.` },
          { title: `Una joya por descubrir en ${region}`, body: `Tu ojeador vuelve de ${region} convencido: un juvenil de 18 años que «tiene algo que no se enseña». No hay informes, solo vídeos borrosos. Piden ${fmtMoney(cost)} y hay prisa.` },
        ]),
        data: { region, cost },
        choices: [
          { id: 'fichar', label: 'Ficharlo a ciegas', desc: 'Puede ser un crack… o un fiasco.', effects: [neg(`−${fmtMoney(cost)}`), neu('45%: gran potencial · 55%: no da el nivel')] },
          { id: 'pasar', label: 'No arriesgar', desc: 'Sin informes no hay fichaje.', effects: [pos('Junta +1')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'fichar' ? needCash(c, Number(ev.data.cost)) ?? (squad(c).length >= MAX_SQUAD ? `Plantilla completa (${MAX_SQUAD})` : null) : null),
    resolve(c, ev, choice, rng) {
      if (choice === 'pasar') { board(c, 1); return 'Prudencia. Dentro de un año sabrás si fue un error.'; }
      const ref = squadRef(squad(c));
      const hit = rng.chance(0.45);
      const ovr = hit ? ref - rng.int(7, 10) : ref - rng.int(14, 18);
      const nat = ev.data.region === 'Sudamérica' ? rng.pick(['ARG', 'BRA', 'URU', 'COL']) : ev.data.region === 'África' ? rng.pick(['NGA', 'SEN', 'MAR']) : 'ESP';
      const p = makePlayer(rng, { pos: rng.pick(['EXT', 'DC', 'MCO', 'MC', 'DFC', 'LAT'] as Position[]), age: 18, ovr, pot: hit ? ovr + rng.int(14, 20) : ovr + rng.int(2, 5), nat });
      p.contract = 4; p.signedSeason = c.season; p.boughtFor = Number(ev.data.cost);
      money(c, -Number(ev.data.cost), `Fichaje: ${p.name}`);
      squad(c).push(p); assignNumbers(squad(c));
      c.stats.signedU21++;
      return hit ? `${p.name} llega y en el primer entrenamiento ya hay murmullos: potencial de ${p.pot}.` : `${p.name} llega con mucho ruido y poco fútbol: su techo parece ${p.pot}.`;
    },
  },

  // ——— Guerra psicológica, arbitraje y rivalidades ———
  {
    id: 'rival_ataca', news: 'prensa', cooldown: 6,
    weight: (c) => { const f = nextFixture(c); return f && !f.comp && c.md >= 2 ? 0.45 : 0; },
    headlines: (c, ev) => { const r = club(c, String(ev.data.opp)).name; return { entrar: `El míster responde al técnico del ${r}`, callar: `El míster ignora las provocaciones del ${r}`, ironia: `La ironía del míster calienta el duelo ante el ${r}` }; },
    create(c) {
      const f = nextFixture(c)!;
      const opp = club(c, f.home === c.clubId ? f.away : f.home);
      return {
        kicker: 'Prensa · Previa',
        ...vary(c, 'rival_ataca', [
          { title: `El técnico del ${opp.name} va a por ti`, body: `«Su equipo juega a no perder y él vive de la suerte». El entrenador del ${opp.name} abre la semana con un ataque directo. Los micrófonos esperan tu respuesta.` },
          { title: `Dardos desde el banquillo del ${opp.name}`, body: `«Juegan a no perder y viven de la suerte». Así abre la semana el entrenador del ${opp.name}. Los micrófonos te buscan para la réplica.` },
        ]),
        data: { opp: opp.id },
        choices: [
          { id: 'entrar', label: 'Entrar al trapo', desc: 'Si ganas, serás un héroe. Si pierdes…', effects: [pos('Vestuario +4'), neu('Ganar: afición +4 · Perder: junta y afición −4')] },
          { id: 'callar', label: 'No responder', desc: 'Perfil bajo: se habla en el campo.', effects: [pos('Junta +2')] },
          { id: 'ironia', label: 'Contestar con ironía', desc: 'La grada se ríe; el rival se calienta.', effects: [pos('Afición +3'), neg(`${opp.name} más motivado (+1)`)] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const opp = club(c, String(ev.data.opp)).name;
      if (choice === 'entrar') { moraleAll(c, 4); c.mods.pressBold = true; return `Cruce de declaraciones. El partido ante el ${opp} ya tiene morbo.`; }
      if (choice === 'callar') { board(c, 2); return 'Silencio. En el palco valoran la elegancia.'; }
      fans(c, 3); c.mods.oppBoost = Math.max(c.mods.oppBoost, 1);
      return `Tu respuesta se hace viral. En el ${opp} no les ha hecho gracia.`;
    },
  },
  {
    id: 'arbitraje', news: 'prensa', cooldown: 8,
    weight: (c) => (c.results.some((r) => !r.comp) && lastResults(c, 1)[0] !== 'W' ? 0.45 : 0),
    headlines: () => ({ quejarse: 'El míster carga contra el arbitraje', acatar: 'El míster acata el arbitraje pese a la polémica' }),
    create(c) {
      const last = [...c.results].reverse().find((r) => !r.comp)!;
      const opp = club(c, last.home === c.clubId ? last.away : last.home);
      return {
        kicker: 'Prensa · Polémica',
        ...vary(c, 'arbitraje', [
          { title: `Polémica arbitral ante el ${opp.name}`, body: 'Un penalti no pitado y un gol anulado por un fuera de juego milimétrico. Las imágenes dan la razón a tu equipo y el vestuario está indignado.' },
          { title: 'El vestuario estalla con el arbitraje', body: `Un penalti clamoroso sin pitar y un gol anulado por centímetros ante el ${opp.name}. Las repeticiones os dan la razón y el vestuario echa humo.` },
        ]),
        data: { opp: opp.id },
        choices: [
          { id: 'quejarse', label: 'Quejarse en público', desc: 'Defiendes a los tuyos. La federación puede multarte.', effects: [pos('Afición +5 · Vestuario +3'), neg('40%: multa y Junta −3')] },
          { id: 'acatar', label: 'Acatar y pasar página', desc: '«Los árbitros también se equivocan».', effects: [pos('Junta +3'), neg('Afición −2')] },
        ],
      };
    },
    resolve(c, _ev, choice, rng) {
      if (choice === 'quejarse') {
        fans(c, 5); moraleAll(c, 3);
        if (rng.chance(0.4)) { money(c, -60_000, 'Multa federativa'); board(c, -3); return 'La grada te aclama… y la federación te multa con 60 K€.'; }
        return 'Tus palabras abren los informativos. Esta vez, sin sanción.';
      }
      board(c, 3); fans(c, -2);
      return 'Imagen de señorío. Parte de la grada esperaba más carácter.';
    },
  },
  {
    id: 'prima_terceros', news: 'junta', cooldown: 99,
    weight: (c) => { const f = nextFixture(c); return f && !f.comp && c.md >= 8 ? 0.3 : 0; },
    headlines: () => ({ denunciar: 'El míster denuncia un intento de prima a terceros', rechazar: 'El vestuario rechaza el maletín', aceptar: 'Sombras de maletín en el vestuario' }),
    create(c) {
      const f = nextFixture(c)!;
      const opp = club(c, f.home === c.clubId ? f.away : f.home);
      const interested = table(c).map((r) => r.clubId).find((id) => id !== c.clubId && id !== opp.id)!;
      return {
        kicker: 'Junta directiva · Ética',
        ...vary(c, 'prima_terceros', [
          { title: 'Un intermediario ofrece un maletín', body: `Un intermediario cercano al ${club(c, interested).name} ofrece una prima a tus jugadores si ganan al ${opp.name}. Dinero fácil y nadie lo sabría… en teoría.` },
          { title: 'Un maletín ronda el vestuario', body: `Un intermediario del entorno del ${club(c, interested).name} ofrece una prima a tus jugadores si ganan al ${opp.name}. Dinero fácil y, en teoría, nadie lo sabrá.` },
        ]),
        data: { opp: opp.id, interested },
        choices: [
          { id: 'denunciar', label: 'Denunciarlo', desc: 'Lo pones en manos de la federación. La plantilla se queda sin el dinero y en el foco.', effects: [pos('Junta +5 · Afición +3'), neg('Vestuario −5')] },
          { id: 'rechazar', label: 'Rechazarlo en privado', desc: 'Nadie se entera; algún jugador se queda con las ganas.', effects: [pos('Junta +2'), neg('Vestuario −1')] },
          { id: 'aceptar', label: 'Hacer la vista gorda', desc: 'Jugadores motivados. Si sale a la luz, escándalo.', effects: [pos('Vestuario +6'), neg('35%: escándalo (Junta −12, Afición −8)')] },
        ],
      };
    },
    resolve(c, _ev, choice, rng) {
      if (choice === 'denunciar') { board(c, 5); fans(c, 3); moraleAll(c, -5); return 'La federación abre expediente. Tu nombre sale reforzado; en el vestuario hay caras largas.'; }
      if (choice === 'rechazar') { board(c, 2); moraleAll(c, -1); return 'El intermediario se marcha con el maletín. Algún jugador no lo entiende.'; }
      moraleAll(c, 6);
      if (rng.chance(0.35)) { board(c, -12); fans(c, -8); return 'Un audio filtrado destapa el maletín. Escándalo mayúsculo.'; }
      return 'Nadie habla del tema. Por ahora.';
    },
  },

  // ——— Copa y Europa ———
  {
    id: 'rotacion_copa', news: 'vestuario', cooldown: 5,
    weight: (c) => (userCupTie(c) ? 1.1 : 0),
    headlines: (_c, ev) => ({ rotar: `El míster dosifica a sus titulares pensando en la ${ev.data.cup}`, todo: `Todo a la ${ev.data.cup}: el míster no se guarda nada` }),
    create(c) {
      const t = userCupTie(c)!;
      const rival = club(c, t.tie.home === c.clubId ? t.tie.away : t.tie.home);
      return {
        kicker: `${t.cup.name} · ${t.round.name}`,
        ...vary(c, 'rotacion_copa', [
          { title: `Eliminatoria ante el ${rival.name}: ¿dosificar o ir con todo?`, body: `Entre semana se juega la ${t.round.name.toLowerCase()} de la ${t.cup.name} y el fin de semana vuelve la liga. El cuerpo técnico pide decidir ya cómo se reparten los esfuerzos.` },
          { title: `El ${rival.name} y la liga: no hay piernas para todo`, body: `La ${t.round.name.toLowerCase()} de la ${t.cup.name} cae entre semana y el domingo hay liga. El cuerpo técnico necesita saber ya cómo repartir las fuerzas.` },
        ]),
        data: { cup: t.cup.name, round: t.round.name },
        choices: [
          { id: 'rotar', label: 'Dosificar a los titulares', desc: 'Trabajo regenerativo toda la semana; la grada no quiere ver suplentes en liga.', effects: [pos('Titulares +8 de físico'), neg('Afición −4')] },
          { id: 'todo', label: 'Ir con todo', desc: 'Máxima ambición en las dos competiciones.', effects: [pos('Afición +3 · Vestuario +2'), neg('20%: lesión de un titular')] },
        ],
      };
    },
    resolve(c, ev, choice, rng) {
      const xi = starters(c);
      if (choice === 'rotar') { for (const p of xi) p.fitness = Math.min(100, p.fitness + 8); fans(c, -4); return 'Los titulares descansan: llegarán frescos a la eliminatoria.'; }
      fans(c, 3); moraleAll(c, 2);
      if (xi.length && rng.chance(0.2)) { const p = rng.pick(xi); p.out = { kind: 'lesion', matches: 2 }; ensureLineup(c); return `Ambición total… y un precio: ${p.name} se lesiona en el último entrenamiento.`; }
      return `Todos disponibles y con hambre para la ${String(ev.data.cup)}.`;
    },
  },
  {
    id: 'prima_ronda', news: 'vestuario', cooldown: 6,
    weight: (c) => (userCupTie(c) && !c.mods.cupBonus ? 0.7 : 0),
    headlines: (_c, ev) => ({ prometer: `Prima especial si el equipo supera la ${String(ev.data.round).toLowerCase()} de la ${ev.data.cup}`, austeridad: 'El club descarta primas extra por la eliminatoria' }),
    create(c) {
      const t = userCupTie(c)!;
      const amount = roundMoney(clamp(finances(c).budget * 0.03, 150_000, 1_500_000));
      return {
        kicker: `${t.cup.name} · ${t.round.name}`,
        ...vary(c, 'prima_ronda', [
          { title: 'Los capitanes piden una prima por pasar de ronda', body: `Antes de la ${t.round.name.toLowerCase()} de la ${t.cup.name}, los capitanes piden ${fmtMoney(amount)} para la plantilla si el equipo pasa. Solo se paga si se gana.` },
          { title: `El vestuario pide prima para la ${t.cup.name}`, body: `Los capitanes llaman a tu puerta antes de la ${t.round.name.toLowerCase()}: quieren ${fmtMoney(amount)} para la plantilla si el equipo pasa. Solo se cobraría en caso de victoria.` },
        ]),
        data: { amount, cup: t.cup.name, round: t.round.name },
        choices: [
          { id: 'prometer', label: 'Prometer la prima', desc: 'Motivación extra; solo pagas si pasáis.', effects: [pos('Vestuario +5'), neg(`−${fmtMoney(amount)} si pasáis`)] },
          { id: 'austeridad', label: 'No hay prima', desc: 'Jugar la copa ya es el premio.', effects: [pos('Junta +2'), neg('Vestuario −2')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      if (choice === 'prometer') { c.mods.cupBonus = Number(ev.data.amount); moraleAll(c, 5); return 'Prima pactada. El vestuario sale del despacho con otra cara.'; }
      board(c, 2); moraleAll(c, -2);
      return 'Sin primas extra. Algún veterano arruga el gesto.';
    },
  },

  // ——— Dilema inventado por la IA (solo si hay alguno en la reserva) ———
  {
    id: 'dilema_ia', news: 'vestuario', cooldown: 3,
    weight: (c) => (c.dilemmas?.length && !c.daily ? 1.4 : 0),
    headlines: (_c, ev) => ({ a: String(ev.data.h0 ?? ''), b: String(ev.data.h1 ?? ''), c: String(ev.data.h2 ?? '') }),
    create(c) {
      const raw = c.dilemmas?.shift();
      const d = raw && validateDilemma(raw, squad(c).map((p) => p.name));
      if (!d || typeof d === 'string') return null;   // el jugador ya no está o la reserva llegó dañada
      // El cromo del jugador solo si él es el protagonista o alguna opción le afecta; si no, retrato de quien lo plantea
      const featured = d.role === 'jugador' || d.choices.some((ch) => ch.effects.some((k) => k.startsWith('jugador_')));
      const p = d.player && featured ? squad(c).find((x) => x.name === d.player) : undefined;
      const amount = dilemmaCash(c);
      const data: Record<string, number | string> = { role: d.role, news: d.topic, amount };
      d.choices.forEach((ch, i) => { data[`e${i}`] = ch.effects.join(','); data[`r${i}`] = ch.result; data[`h${i}`] = ch.headline; });
      return {
        kicker: `${TOPIC_LABEL[d.topic]} · Dilema`, title: d.title, body: d.body, playerId: p?.id, data,
        choices: d.choices.map((ch, i) => ({ id: 'abc'[i], label: ch.label, desc: ch.desc, effects: ch.effects.map((k) => effectTag(k, amount, p?.name)) })),
      };
    },
    check: (c, ev, choice) => {
      const keys = dilemmaKeys(ev, choice);
      if (keys.some((k) => k.startsWith('jugador_')) && !findP(c, ev.playerId)) return 'El jugador ya no está en el club';
      return keys.includes('caja_menos') ? needCash(c, Number(ev.data.amount)) : null;
    },
    resolve(c, ev, choice) {
      const p = findP(c, ev.playerId);
      for (const k of dilemmaKeys(ev, choice)) applyEffect(c, k, Number(ev.data.amount), p);
      return String(ev.data[`r${'abc'.indexOf(choice)}`] ?? 'Decisión tomada.');
    },
  },
];

/** Chispas para variar los dilemas: con los mismos hechos el modelo tiende a contar siempre lo mismo. */
const DILEMMA_SPARKS: [string, Dilemma['role']][] = [
  ['un patrocinador local con una propuesta peculiar', 'patrocinador'],
  ['una petición de la peña más antigua del club', 'aficionado'],
  ['un problema en la ciudad deportiva o en el césped', 'director'],
  ['un juvenil del filial que despierta interés fuera', 'director'],
  ['una polémica en las redes sociales', 'periodista'],
  ['el médico pide cuidar a un jugador cargado', 'medico'],
  ['un veterano que piensa en su futuro', 'jugador'],
  ['un diario pide una entrevista exclusiva', 'periodista'],
  ['el presidente quiere un gesto con la ciudad', 'presidente'],
  ['un conflicto de horarios o un viaje complicado', 'director'],
  ['el cuerpo técnico propone una apuesta táctica arriesgada', 'director'],
  ['un jugador con problemas fuera del campo', 'jugador'],
  ['una tradición del club que alguien quiere cambiar', 'presidente'],
  ['la grada pide más minutos para la cantera', 'aficionado'],
  ['dos jugadores se disputan un rol en el campo', 'jugador'],
  ['una propuesta para recortar gastos del día a día', 'presidente'],
];

/** Hechos para que la IA invente un dilema: el club por dentro, sus protagonistas y lo que ya ha pasado. */
export function dilemmaFacts(c: Career) {
  const me = userClub(c);
  const xi = new Set(c.lineup);
  const players = [...me.squad].sort((a, b) => Number(xi.has(b.id)) - Number(xi.has(a.id)) || b.ovr - a.ovr).slice(0, 9);
  const [tema, protagonista] = DILEMMA_SPARKS[hashString(`${c.seed}:${c.season}:${c.md}:chispa`) % DILEMMA_SPARKS.length];
  return {
    pista: { tema, protagonista },
    club: me.name, ciudad: me.city, estadio: me.stadium, division: DIVISION_TITLE[me.division],
    posicion: hasPlayed(c) ? positionOf(c) : null, jornada: c.md, objetivo: objectiveText(c), racha: c.stats.streak,
    ultimos: lastResults(c, 5).join(' '), junta: { confianza: Math.round(c.board.confidence), caracter: BOARD_TRAIT_LABEL[boardTrait(me.id)] },
    aficion: Math.round(c.fans), vestuario: teamMorale(me.squad), palabra: Math.round(c.credibility), caja: fmtMoney(c.balance),
    capitan: findP(c, me.captainId)?.name ?? null, idolo: findP(c, c.idolId)?.name ?? null, mister: c.manager,
    jugadores: players.map((p) => ({ nombre: p.name, puesto: p.pos, edad: p.age, media: p.ovr, personalidad: p.personality, moral: p.morale, titular: xi.has(p.id) })),
    recientes: c.news.slice(0, 8).map((n) => n.title),
    memoria: memoryFacts(c),
  };
}

/** Guarda un dilema de la IA en la reserva (como mucho dos) si es válido para esta plantilla. */
export function queueDilemma(c: Career, raw: unknown): Career {
  const d = validateDilemma(raw, userClub(c).squad.map((p) => p.name));
  if (typeof d === 'string' || c.daily) return c;
  return { ...c, dilemmas: [...(c.dilemmas ?? []), d].slice(-2) };
}

function youngCandidates(c: Career) {
  return squad(c).filter((p) => p.age <= 20 && p.pot >= p.ovr + 8 && !c.lineup.includes(p.id) && !p.out && p.season.apps < Math.max(1, c.md / 2));
}

const abs = (c: Career) => c.season * 100 + c.md;

/** Tras cada jornada: con cierta probabilidad aparece un evento que exige decisión. */
export function maybeTriggerEvent(c: Career, rng: Rng, chance = 0.6) {
  if (c.events.length || !rng.chance(chance)) return;
  const eligible = DEFS.filter((d) => {
    const last = c.eventLog[d.id];
    if (last !== undefined && (d.cooldown >= 99 ? Math.floor(last / 100) === c.season : abs(c) - last < d.cooldown)) return false;
    return d.weight(c) > 0;
  });
  if (!eligible.length) return;
  // Lo que ya salió esta temporada tiene muchas menos papeletas: así rotan más situaciones
  const seen = (id: string) => c.eventLog[id] !== undefined && Math.floor(c.eventLog[id] / 100) === c.season;
  const def = rng.weighted(eligible, (d) => d.weight(c) * (seen(d.id) && d.id !== 'dilema_ia' ? 0.3 : 1));
  const draft = def.create(c, rng);
  if (!draft) return;
  const ev: GameEvent = { id: `e${abs(c)}-${def.id}`, def: def.id, season: c.season, md: c.md, ai: false, ...draft };
  c.events.push(ev);
  c.eventLog[def.id] = abs(c);
  if (def.id === 'dilema_ia') { ev.ai = true; return; } // ya lo escribió la IA
  const player = draft.playerId ? findP(c, draft.playerId) : undefined;
  c.narratives.push({
    id: `r-${ev.id}`, kind: 'evento', target: 'event', targetId: ev.id,
    facts: {
      tipo: def.id, titular: ev.title, situacion: ev.body, club: userClub(c).name, mister: c.manager,
      jugador: player ? { nombre: player.name, edad: player.age, media: player.ovr, potencial: player.pot, personalidad: player.personality, moral: player.morale } : undefined,
      opciones: ev.choices.map((x) => ({ nombre: x.label, detalle: x.desc, efectos: x.effects.map((e) => e.text) })),
      contexto: { posicion: positionOf(c), jornada: c.md - 1, racha: c.stats.streak, confianzaJunta: Math.round(c.board.confidence), caja: fmtMoney(c.balance) },
      memoria: memoryFacts(c),
    },
  });
}

/** Motivo por el que una opción no se puede elegir ahora mismo (o null). Se usa al mostrar y al resolver. */
export function choiceBlocker(c: Career, ev: GameEvent, choiceId: string): string | null {
  const choice = ev.choices.find((x) => x.id === choiceId);
  const def = DEFS.find((d) => d.id === ev.def);
  if (!choice || !def) return 'Opción no válida';
  return choice.disabled ?? def.check?.(c, ev, choiceId) ?? null;
}

export function resolveEvent(career: Career, eventId: string, choiceId: string): { career: Career; outcome: string; blocked?: boolean } {
  const original = career.events.find((e) => e.id === eventId);
  if (!original) return { career, outcome: '', blocked: true };
  const blocker = choiceBlocker(career, original, choiceId);
  if (blocker) return { career, outcome: blocker, blocked: true };
  const c = structuredClone(career);
  const ev = c.events.find((e) => e.id === eventId)!;
  const def = DEFS.find((d) => d.id === ev.def)!;
  const choice = ev.choices.find((x) => x.id === choiceId)!;
  const rng = makeRng(c.seed);
  const who = findP(c, ev.playerId)?.name;
  const title = (ev.playerId && !who ? undefined : def.headlines(c, ev, who ?? '')[choiceId]) ?? ev.title;
  const outcome = def.resolve(c, ev, choiceId, rng);
  c.events = c.events.filter((e) => e.id !== eventId);
  c.narratives = c.narratives.filter((n) => n.targetId !== eventId);
  const tones = choice.effects.map((e) => e.tone);
  const tone: Tone = tones.filter((t) => t === 'pos').length >= tones.filter((t) => t === 'neg').length ? 'pos' : 'neg';
  addNews(c, (typeof ev.data.news === 'string' ? ev.data.news : def.news) as NewsKind, { title, body: `${ev.body}\n\nDecisión del míster: ${choice.label}. ${outcome}` }, tone);
  const weight = choice.effects.length + (choice.effects.some((e) => e.promise) ? 2 : 0);
  c.seasonLog.decisions = [...(c.seasonLog.decisions ?? []), { md: ev.md, title, choice: choice.label, tone, weight }].slice(-12);
  c.seed = rng.state;
  return { career: c, outcome };
}

/** Opciones que se pueden elegir ahora mismo (para bots, tests y simulaciones). */
export const availableChoices = (c: Career, ev: GameEvent) => ev.choices.filter((ch) => !choiceBlocker(c, ev, ch.id));

/** Para tests: ¿se cumplen ahora las condiciones de aparición de este evento? */
export const eventEligible = (c: Career, id: string) => (DEFS.find((d) => d.id === id)?.weight(c) ?? 0) > 0;

/** Para tests y desarrollo: fuerza un evento concreto (sin mirar si es elegible). */
export function forceEvent(c: Career, id: string, rng: Rng) {
  const def = DEFS.find((d) => d.id === id)!;
  const draft = def.create(c, rng);
  if (!draft) return null;
  const ev: GameEvent = { id: `e${abs(c)}-${def.id}`, def: def.id, season: c.season, md: c.md, ai: false, ...draft };
  c.events.push(ev);
  return ev;
}

export const EVENT_IDS = DEFS.map((d) => d.id);
