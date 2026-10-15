// Eventos con decisiones. Cada opción modifica el estado real de la carrera.
import type { Career, EffectTag, EventChoice, GameEvent, NewsKind, Player } from './types';
import { GIANT_CLUBS, baseWage, playerValue, roundMoney } from './data';
import { club, nextFixture, objectiveLabel, positionOf, table, totalMatchdays, userClub } from './league';
import { APPROACHES, FORMATIONS, autoLineup, effRating, posPenalty } from './team';
import { buildSheet, simulateMatch, aiApproach } from './sim';
import { makeRng, clamp, type Rng } from './rng';
import { addNews, board, ensureLineup, fans, finances, fmtMoney, money, moraleAll, moraleOne } from './common';
import { executeSale, maybeIncomingOffer, sellBlocker } from './transfers';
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
const OBJ_STEPS = [1, 3, 4, 6, 8];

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
        kicker: 'Mercado · Oferta formal', title: `El ${buyer} va a por ${p.name}`, playerId: p.id,
        body: `El ${buyer} ha presentado una oferta formal de ${fmtMoney(amount)} por ${p.name}, tu jugador más determinante (${p.ovr} de media). El jugador está tentado: puede ser el salto de su carrera. La decisión es tuya.`,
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
    weight: (c) => (youngCandidates(c).length && c.md >= 2 ? 1 : 0),
    create(c, rng) {
      const p = rng.weighted(youngCandidates(c), (x) => x.pot - x.ovr);
      return {
        kicker: 'Vestuario · Cantera', title: `${p.name} pide paso`, playerId: p.id,
        body: `${p.name} (${p.age} años, ${p.ovr} de media y potencial ${p.pot}) ha pedido una reunión. Siente que entrena mejor que algunos titulares y quiere minutos ya. Su agente deja caer que hay clubes interesados.`,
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
        kicker: 'Vestuario · Capitán', title: `${cap.name} da un golpe en la mesa`, playerId: cap.id,
        body: `El capitán ${cap.name} ha pedido hablar contigo tras ${losses} derrotas en los últimos tres partidos. Cree que el equipo ha perdido la identidad y que algunos compañeros no están dando la talla. El vestuario espera tu reacción.`,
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
    headlines: (_c, ev) => (ev.data.mode === 'subir'
      ? { aceptar: `El míster recoge el guante: ${objectiveLabel(Number(ev.data.nt)).toLowerCase()}`, rechazar: 'El míster frena a la junta y mantiene el objetivo' }
      : { aceptar: 'La junta rebaja el objetivo y recorta el presupuesto', rechazar: 'El míster mantiene el objetivo pese a la mala racha' }),
    weight(c) {
      if (c.md < 7 || c.md > 12) return 0;
      const p = positionOf(c), t = c.board.target;
      return (p <= t - 2 && t > 1) || p >= t + 3 ? 1.4 : 0;
    },
    create(c): Draft {
      const p = positionOf(c), t = c.board.target;
      const idx = OBJ_STEPS.findIndex((x) => x >= t);
      if (p <= t - 2) {
        const nt = OBJ_STEPS[Math.max(0, idx - 1)];
        return {
          kicker: 'Junta directiva · Objetivos', title: 'La junta sube el listón',
          body: `Vais ${p}º y el consejo está encantado. Proponen ampliar el objetivo a «${objectiveLabel(nt)}» con una prima un 50% mayor si lo consigues. Rechazarlo se leería como falta de ambición.`,
          data: { mode: 'subir', nt },
          choices: [
            { id: 'aceptar', label: 'Aceptar el reto', desc: 'Más presión, más recompensa.', effects: [neu(`Objetivo: ${objectiveLabel(nt)}`), pos('Prima de objetivo +50%'), pos('Junta +5')] },
            { id: 'rechazar', label: 'Mantener el objetivo actual', desc: 'Prudencia ante todo.', effects: [neg('Junta −6')] },
          ],
        };
      }
      const nt = OBJ_STEPS[Math.min(OBJ_STEPS.length - 1, idx + 1)];
      const cut = roundMoney(Math.max(300_000, finances(c).budget * 0.08));
      return {
        kicker: 'Junta directiva · Objetivos', title: 'La junta rebaja las expectativas',
        body: `Con el equipo ${p}º, el consejo propone rebajar el objetivo a «${objectiveLabel(nt)}» a cambio de recortar ${fmtMoney(cut)} del presupuesto. Mantener el objetivo actual supone seguir con la soga al cuello.`,
        data: { mode: 'bajar', nt, cut },
        choices: [
          { id: 'aceptar', label: 'Aceptar el nuevo objetivo', desc: 'Respiras, pero pierdes recursos.', effects: [neu(`Objetivo: ${objectiveLabel(nt)}`), neg(`−${fmtMoney(cut)}`), pos('Junta +3')] },
          { id: 'rechazar', label: 'Mantener el objetivo y la presión', desc: 'Confías en remontar.', effects: [neg('Junta −2'), pos('Vestuario +3: valoran tu ambición')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const nt = Number(ev.data.nt);
      if (ev.data.mode === 'subir') {
        if (choice === 'aceptar') { c.board.target = nt; c.mods.bonusMult = 1.5; board(c, 5); return `Nuevo objetivo: ${objectiveLabel(nt).toLowerCase()}. El palco sueña.`; }
        board(c, -6); return 'La junta toma nota de tu prudencia. No le ha gustado.';
      }
      if (choice === 'aceptar') { c.board.target = nt; money(c, -Number(ev.data.cut), 'Recorte presupuestario'); board(c, 3); return `Objetivo rebajado a ${objectiveLabel(nt).toLowerCase()}, con recorte incluido.`; }
      board(c, -2); moraleAll(c, 3); return 'Mantienes el reto. El vestuario agradece la confianza.';
    },
  },
  {
    id: 'presion_financiera', news: 'finanzas', cooldown: 8,
    headlines: () => ({ pagar: 'El club salda el pago extraordinario con su caja', prestamo: 'El club pide un préstamo para tapar el agujero', recortes: 'Tijeretazo en el cuerpo técnico para cuadrar las cuentas' }),
    weight: (c) => (c.md >= 3 ? (c.balance < 2_000_000 ? 1.2 : 0.7) : 0),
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
        kicker: 'Finanzas · Urgente', title: 'Golpe a las cuentas',
        body: `${reason}. El club debe afrontar un pago de ${fmtMoney(cost)} de forma inmediata. El director financiero te presenta tres salidas.`,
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
    weight: (c) => (squad(c).some((p) => p.age <= 21 && p.pot - p.ovr >= 5) ? 0.8 : 0),
    create(c, rng) {
      const p = rng.weighted(squad(c).filter((x) => x.age <= 21 && x.pot - x.ovr >= 5), (x) => x.pot - x.ovr);
      const gain = Math.min(rng.int(3, 5), p.pot - p.ovr + 2);
      const newWage = roundMoney(Math.max(p.wage, baseWage(p.ovr + gain, p.age)) * 1.4);
      return {
        kicker: 'Cantera · Revelación', title: `El estirón de ${p.name}`, playerId: p.id,
        body: `Los técnicos no dan crédito: ${p.name} (${p.age} años) ha dado un salto enorme en las últimas semanas. Su media sube de ${p.ovr} a ${p.ovr + gain}. Los ojeadores rivales ya lo han detectado.`,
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
        kicker: 'Club · Amistoso', title: `El ${rival.name} propone un amistoso`,
        body: `Aprovechando el parón, el ${rival.name} os invita a un amistoso en ${rival.stadium}. Taquilla a repartir y minutos para quien los necesite, pero también riesgo de lesiones y desgaste.`,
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
        kicker: 'Afición · Protesta', title: 'La grada estalla contra el planteamiento',
        body: `Pitos y pañuelos tras la última derrota. La afición considera que el planteamiento ${APPROACHES[cl.approach].label.toLowerCase()} ${off ? 'deja al equipo desnudo atrás' : 'es demasiado conservador'} y exige un cambio. Las peñas han convocado una protesta a las puertas de ${cl.stadium}.`,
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
    id: 'rueda_prensa', news: 'prensa', cooldown: 4,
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
          ? `Llevan ${s} victorias seguidas. ¿Es ${userClub(c).name} candidato a algo más que «${objectiveLabel(c.board.target).toLowerCase()}»?`
          : `El próximo rival es el ${opp.name}, ${oppPos}º en la tabla. ¿Qué partido espera?`;
      const pressing = c.stats.streak <= -1 || positionOf(c) > c.board.target;
      return {
        kicker: 'Prensa · Previa', title: 'Rueda de prensa previa',
        body: `Sala de prensa llena antes de ${home ? 'recibir' : 'visitar'} al ${opp.name}. La pregunta que abre la comparecencia: «${q}»`,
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
        kicker: 'Vestuario · Conflicto', title: `${p.name} quiere marcharse`, playerId: p.id,
        body: `${p.name} ha comunicado al club que no está contento (moral ${p.morale}/100) y pide salir. Su entorno asegura que no renovará si nada cambia, y su malestar empieza a notarse en los entrenamientos.`,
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
        kicker: 'Servicios médicos · Baja', title: `Lesión de ${p.name} en el entrenamiento`, playerId: p.id,
        body: `${p.name} se ha retirado cojeando de la sesión de hoy. Los médicos estiman una baja de ${matches} partidos. Existe la opción de un tratamiento intensivo: caro y con riesgo de recaída.`,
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
        kicker: 'Club · Patrocinio', title: 'Oferta de patrocinio con letra pequeña',
        body: `Una cadena de supermercados quiere aparecer en la camiseta y adelanta ${fmtMoney(amount)}. La letra pequeña: si no cumples el objetivo de la junta, el club deberá devolver ${fmtMoney(penalty)}. También hay una propuesta para vender el nombre del estadio.`,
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
];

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
  const def = rng.weighted(eligible, (d) => d.weight(c));
  const draft = def.create(c, rng);
  if (!draft) return;
  const ev: GameEvent = { id: `e${abs(c)}-${def.id}`, def: def.id, season: c.season, md: c.md, ai: false, ...draft };
  c.events.push(ev);
  c.eventLog[def.id] = abs(c);
  const player = draft.playerId ? findP(c, draft.playerId) : undefined;
  c.narratives.push({
    id: `r-${ev.id}`, kind: 'evento', target: 'event', targetId: ev.id,
    facts: {
      tipo: def.id, titular: ev.title, situacion: ev.body, club: userClub(c).name, mister: c.manager,
      jugador: player ? { nombre: player.name, edad: player.age, media: player.ovr, potencial: player.pot, personalidad: player.personality, moral: player.morale } : undefined,
      opciones: ev.choices.map((x) => x.label),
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
  const tone = tones.filter((t) => t === 'pos').length >= tones.filter((t) => t === 'neg').length ? 'pos' : 'neg';
  addNews(c, def.news, { title, body: `${ev.body}\n\nDecisión del míster: ${choice.label}. ${outcome}` }, tone);
  c.seed = rng.state;
  return { career: c, outcome };
}

/** Para tests y desarrollo: fuerza un evento concreto. */
/** Opciones que se pueden elegir ahora mismo (para bots, tests y simulaciones). */
export const availableChoices = (c: Career, ev: GameEvent) => ev.choices.filter((ch) => !choiceBlocker(c, ev, ch.id));

/** Para tests: ¿se cumplen ahora las condiciones de aparición de este evento? */
export const eventEligible = (c: Career, id: string) => (DEFS.find((d) => d.id === id)?.weight(c) ?? 0) > 0;

export function forceEvent(c: Career, id: string, rng: Rng) {
  const def = DEFS.find((d) => d.id === id)!;
  const draft = def.create(c, rng);
  if (!draft) return null;
  const ev: GameEvent = { id: `e${abs(c)}-${def.id}`, def: def.id, season: c.season, md: c.md, ai: false, ...draft };
  c.events.push(ev);
  return ev;
}

export const EVENT_IDS = DEFS.map((d) => d.id);
