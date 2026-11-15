// Vestuario: el vínculo del míster con cada jugador y las conversaciones con ellos.
// Los jugadores escriben cuando pasa algo que les importa; el míster responde (o no) y puede abrir charlas, con límite.
// Todo funciona sin IA: los textos salen de plantillas según la personalidad; la IA, si está, solo les da voz propia.
import type { Career, ChatMsg, ChatThread, ChatTopic, EffectTag, EventChoice, MatchResult, Personality, Player, Tone } from './types';
import { userClub } from './league';
import { bondOf, moraleAll, moraleOne, shiftBond, teamMorale } from './common';
import { clamp } from './rng';
import { abs, neg, neu, pos, vary } from './eventkit';
import { lineOf, memoryFacts, promiseBlocker, promisePlayingTime, promiseTag, trustNote, trusted } from './promises';
import type { TxResult } from './transfers';

export const MAX_TALKS = 2;   // charlas que puede abrir el míster por jornada
const MAX_MSGS = 12;          // mensajes guardados por jugador
const TTL = 3;                // jornadas para contestar antes de que cuente como ignorado
const MAX_NEW = 1;            // mensajes nuevos por jornada, como mucho
const MAX_OPEN = 3;           // conversaciones esperando respuesta a la vez, como mucho
const SPACING = 3;            // jornadas mínimas entre dos mensajes del mismo jugador

// ——— Vínculo ———
export function bondLabel(b: number): { text: string; tone: Tone } {
  if (b >= 85) return { text: 'Te seguiría a muerte', tone: 'pos' };
  if (b >= 70) return { text: 'Confía en ti', tone: 'pos' };
  if (b > 30) return { text: 'Relación correcta', tone: 'neu' };
  if (b > 15) return { text: 'Recela de ti', tone: 'neg' };
  return { text: 'Relación rota', tone: 'neg' };
}

// ——— Voz de cada personalidad ———
type Voice = 'serio' | 'directo' | 'cercano';
const VOICE: Record<Personality, Voice> = {
  lider: 'serio', profesional: 'serio', tranquilo: 'serio',
  ambicioso: 'directo', temperamental: 'directo',
  leal: 'cercano', showman: 'cercano', irregular: 'cercano',
};
type Lines = Record<Voice, string[]>;
const say = (c: Career, p: Player, key: string, lines: Lines) => vary(c, `chat:${key}:${VOICE[p.personality]}`, lines[VOICE[p.personality]]);
const demanding = (p: Player) => ['lider', 'profesional', 'ambicioso'].includes(p.personality);

// ——— Hilos ———
const threadOf = (c: Career, id: string): ChatThread => ((c.chats ??= {})[id] ??= { msgs: [] });

function post(c: Career, p: Player, from: ChatMsg['from'], text: string, at = abs(c)): ChatMsg {
  const t = threadOf(c, p.id);
  t.seq = (t.seq ?? 0) + 1;
  const m: ChatMsg = { id: `ch-${p.id}-${t.seq}`, at, from, text };
  t.msgs = [...t.msgs, m].slice(-MAX_MSGS);
  return m;
}

/** Contexto de la jornada recién jugada para decidir quién escribe. */
interface Ctx { now: number; started: Set<string>; scored: Map<string, number>; recovered: Set<string> }

/** Partidos de liga seguidos (los últimos) en los que el jugador no salió de inicio. */
function benchRun(c: Career, id: string): number {
  let n = 0;
  for (const r of [...c.results].reverse()) {
    if (r.comp || (r.home !== c.clubId && r.away !== c.clubId)) continue;
    if (r.lineups[r.home === c.clubId ? 'home' : 'away'].includes(id)) break;
    if (++n >= 6) break;
  }
  return n;
}
/** Se cree titular: tiene más nivel que alguno de los que juegan en su puesto (los ambiciosos y temperamentales, casi el mismo). */
function deserves(c: Career, p: Player): boolean {
  const xi = c.lineup.map((id) => userClub(c).squad.find((x) => x.id === id)).filter((x): x is Player => !!x);
  // Contra los de su mismo puesto; si su puesto no está en el once, contra los de su línea
  const same = xi.filter((x) => x.pos === p.pos);
  const rivals = same.length ? same : xi.filter((x) => lineOf(x.pos) === lineOf(p.pos));
  return rivals.length > 0 && p.ovr >= Math.min(...rivals.map((x) => x.ovr)) - (VOICE[p.personality] === 'directo' ? 2 : 0);
}
/** Puesto del jugador por media entre los disponibles (1 = el mejor). */
const rank = (c: Career, p: Player) => userClub(c).squad.filter((x) => !x.out && x.ovr > p.ovr).length + 1;

interface Topic {
  priority: number;
  cooldown: number;                 // jornadas entre mensajes de este tema al mismo jugador (99: uno por temporada)
  fact: string;                     // la situación, en palabras (para la IA)
  when(c: Career, p: Player, x: Ctx): boolean;
  text(c: Career, p: Player, x: Ctx): string;
  options(c: Career, p: Player): EventChoice[];
  /** Aplica la respuesta del míster y devuelve lo que contesta el jugador. */
  answer(c: Career, p: Player, choice: string): string;
  /** Si nadie contesta a tiempo. */
  ignored(c: Career, p: Player): void;
}

const B = (n: number): EffectTag => (n >= 0 ? pos(`Vínculo +${n}`) : neg(`Vínculo −${-n}`));
const M = (n: number): EffectTag => (n >= 0 ? pos(`Moral +${n}`) : neg(`Moral −${-n}`));
function apply(p: Player, bond: number, morale = 0) { shiftBond(p, bond); if (morale) moraleOne(p, morale); }

const TOPICS: Record<ChatTopic, Topic> = {
  banquillo: {
    priority: 3, cooldown: 6, fact: 'lleva varios partidos seguidos sin ser titular y cree que merece jugar',
    when: (c, p) => !p.out && p.pos !== 'POR' && deserves(c, p) && benchRun(c, p.id) >= 3 && !c.promises.some((x) => x.status === 'pending' && x.targetId === p.id),
    text: (c, p) => say(c, p, 'banquillo', {
      serio: ['Míster, ¿tiene un minuto? Llevo tres partidos sin salir de inicio y quiero saber qué tengo que mejorar.', 'Le escribo con respeto: entreno al máximo y no juego. Me gustaría entender qué espera de mí.'],
      directo: ['Tres partidos en el banquillo. No he venido aquí a calentar, míster.', '¿Qué más tengo que hacer para jugar? Porque yo no lo veo.'],
      cercano: ['Míster, perdone que le moleste… ¿he hecho algo mal? Hace tiempo que no juego de inicio.', 'Oiga, lo estoy pasando regular sin jugar. ¿Cuenta conmigo?'],
    }),
    options: (c, p) => [
      { id: 'prometer', label: 'Prometerle minutos', desc: '«Vas a jugar: titular en dos de los tres próximos partidos.»', effects: [promiseTag('Titular en 2 de las próximas 3 jornadas'), pos(`Vínculo +${trusted(c, 6)} · Moral +${trusted(c, 10)}${trustNote(c)}`)], disabled: promiseBlocker(c, 'playing_time', p.id) ?? undefined },
      { id: 'explicar', label: 'Explicarle su papel', desc: '«Eres importante, pero ahora mismo otros están mejor. Tu momento llegará.»', effects: [B(2), M(p.personality === 'profesional' || p.personality === 'tranquilo' ? 4 : 2)] },
      { id: 'ganatelo', label: 'Que se lo gane entrenando', desc: '«El puesto se gana en los entrenamientos, no por mensaje.»', effects: demanding(p) ? [pos('Mejor forma'), M(-2), B(-1)] : [M(-5), B(-4)] },
    ],
    answer(c, p, ch) {
      if (ch === 'prometer') {
        promisePlayingTime(c, p, 'vestuario'); apply(p, trusted(c, 6), trusted(c, 10));
        return say(c, p, 'banquillo-si', { serio: ['Gracias, míster. No le fallaré.'], directo: ['Eso quería oír. Ahora a demostrarlo.'], cercano: ['¡Gracias! No sabe lo que significa para mí.'] });
      }
      if (ch === 'explicar') { apply(p, 2, p.personality === 'profesional' || p.personality === 'tranquilo' ? 4 : 2); return say(c, p, 'banquillo-exp', { serio: ['Entendido. Seguiré trabajando.'], directo: ['Vale. Pero no me haga esperar mucho.'], cercano: ['Me quedo más tranquilo. Gracias por explicármelo.'] }); }
      if (demanding(p)) { p.form = clamp(p.form + 0.2, 4, 9.5); apply(p, -1, -2); return 'Muy bien. Lo verá en el campo.'; }
      apply(p, -4, -5);
      return say(c, p, 'banquillo-no', { serio: ['De acuerdo.'], directo: ['Ya. Siempre la misma respuesta.'], cercano: ['Vale… lo intentaré.'] });
    },
    ignored: (_c, p) => apply(p, -4, -3),
  },
  gol: {
    priority: 2, cooldown: 8, fact: 'acaba de marcar en el último partido',
    // Un doblete, o el primer gol de la temporada de alguien que no vive del gol (un joven o uno que no es delantero)
    when: (_c, p, x) => { const g = x.scored.get(p.id) ?? 0; return g >= 2 || (g >= 1 && p.season.goals === g && (p.age <= 21 || !['DC', 'EXT', 'MCO'].includes(p.pos))); },
    text: (c, p) => say(c, p, 'gol', {
      serio: ['Gracias por la confianza, míster. Ojalá sea el primero de muchos.', 'Marcar siempre ayuda. Lo importante es seguir así todo el equipo.'],
      directo: ['¿Lo ha visto, míster? Ya le dije que con espacio no fallo.', 'Esto es solo el principio. Déjeme ahí arriba y verá.'],
      cercano: ['¡Qué ganas tenía de marcar! Este gol también es suyo, míster.', 'Todavía estoy temblando. ¡Gracias por confiar en mí!'],
    }),
    options: (_c, p) => [
      { id: 'felicitar', label: 'Felicitarle', desc: '«Enhorabuena. Te lo has ganado.»', effects: [B(3), M(3)] },
      { id: 'exigir', label: 'Pedirle más', desc: '«Muy bien, pero quiero más. Esto no ha hecho más que empezar.»', effects: demanding(p) ? [pos('Mejor forma'), B(-1)] : [M(-2), B(-2)] },
      { id: 'grupo', label: 'Recordarle que es mérito de todos', desc: '«El gol es del equipo. Sin los demás no llega.»', effects: [pos('Vestuario +1'), B(p.personality === 'showman' ? -3 : -1)] },
    ],
    answer(c, p, ch) {
      if (ch === 'felicitar') { apply(p, 3, 3); return say(c, p, 'gol-si', { serio: ['Gracias, míster.'], directo: ['Y los que vienen.'], cercano: ['¡Gracias! A por el siguiente.'] }); }
      if (ch === 'exigir') {
        if (demanding(p)) { p.form = clamp(p.form + 0.2, 4, 9.5); shiftBond(p, -1); return 'Es lo que pienso yo también.'; }
        apply(p, -2, -2); return 'Vaya. Pensaba que se alegraría un poco más.';
      }
      moraleAll(c, 1); shiftBond(p, p.personality === 'showman' ? -3 : -1);
      return p.personality === 'showman' ? 'Ya… pero el gol lo he metido yo.' : 'Tiene razón, míster.';
    },
    ignored: (_c, p) => apply(p, -2),
  },
  vuelta: {
    priority: 3, cooldown: 4, fact: 'acaba de recibir el alta médica tras una lesión',
    when: (_c, p, x) => x.recovered.has(p.id),
    text: (c, p) => say(c, p, 'vuelta', {
      serio: ['Alta médica, míster. Estoy a su disposición.', 'Ya estoy recuperado. Cuando usted diga.'],
      directo: ['Ya estoy. Póngame, que me sobran ganas.', 'Se acabó la enfermería. Quiero jugar ya.'],
      cercano: ['¡Ya estoy recuperado! Se me ha hecho eterno, míster.', 'Por fin el alta. Gracias a todos por estar pendientes.'],
    }),
    options: () => [
      { id: 'cuento', label: 'Decirle que cuenta con él', desc: '«Te echábamos de menos. Cuento contigo ya.»', effects: [B(3), M(6)] },
      { id: 'calma', label: 'Pedirle calma', desc: '«Sin prisas: primero ponte a tono.»', effects: [pos('Físico +8'), B(1)] },
    ],
    answer(c, p, ch) {
      if (ch === 'cuento') { apply(p, 3, 6); return say(c, p, 'vuelta-si', { serio: ['Gracias. Estaré preparado.'], directo: ['Perfecto. No se arrepentirá.'], cercano: ['¡Qué ganas! Gracias, míster.'] }); }
      p.fitness = Math.min(100, p.fitness + 8); shiftBond(p, 1);
      return 'Entendido. Iré poco a poco.';
    },
    ignored: (_c, p) => apply(p, -2),
  },
  contrato: {
    priority: 2, cooldown: 99, fact: 'se le acaba el contrato y quiere saber si el míster cuenta con él',
    when: (c, p) => p.contract <= 1 && p.age <= 30 && c.md >= 6 && rank(c, p) <= 16,
    text: (c, p) => say(c, p, 'contrato', {
      serio: ['Mi agente me pregunta por mi futuro. Antes de hablar con nadie, quería saber qué piensa usted.'],
      directo: ['Me queda poco contrato y me están llamando. ¿Cuenta conmigo o me busco la vida?'],
      cercano: ['Míster, aquí estoy a gusto, pero se me acaba el contrato y en casa me preguntan…'],
    }),
    options: (_c, p) => [
      { id: 'seguir', label: 'Decirle que quieres que siga', desc: '«Quiero que sigas. Lo hablaremos con calma.» (La renovación se firma en Plantilla.)', effects: [B(5), M(3)] },
      { id: 'esperar', label: 'Aplazarlo al verano', desc: '«Ahora toca competir. En verano lo vemos.»', effects: [B(VOICE[p.personality] === 'directo' ? -6 : -3)] },
      { id: 'libre', label: 'Dejarle decidir', desc: '«Haz lo que creas mejor para ti.»', effects: [B(-6), M(-4)] },
    ],
    answer(c, p, ch) {
      if (ch === 'seguir') { apply(p, 5, 3); return say(c, p, 'contrato-si', { serio: ['Me alegra oírlo. Aquí estaré.'], directo: ['Bien. Que no tarde mucho la oferta.'], cercano: ['¡Qué alivio! Gracias, míster.'] }); }
      if (ch === 'esperar') { shiftBond(p, VOICE[p.personality] === 'directo' ? -6 : -3); return 'Como quiera. Yo también tendré que escuchar otras ofertas.'; }
      apply(p, -6, -4);
      return 'Entiendo el mensaje.';
    },
    ignored: (_c, p) => apply(p, -5),
  },
  moral: {
    priority: 4, cooldown: 6, fact: 'está muy bajo de ánimo',
    when: (_c, p) => !p.out && p.morale <= 28,
    text: (c, p) => say(c, p, 'moral', {
      serio: ['No estoy bien, míster. No es excusa, pero se lo quería decir.'],
      directo: ['Estoy harto. Así no puedo rendir.'],
      cercano: ['Míster, estoy un poco hundido. ¿Podemos hablar?'],
    }),
    options: (_c, p) => [
      { id: 'charla', label: 'Sentarse a hablar con él', desc: '«Ven a mi despacho mañana y lo hablamos con calma.»', effects: [B(3), M(8)] },
      { id: 'descanso', label: 'Darle un par de días libres', desc: '«Desconecta dos días y vuelve con la cabeza limpia.»', effects: [B(2), M(5), pos('Físico +8')] },
      { id: 'espabila', label: 'Exigirle que reaccione', desc: '«Aquí todos tenemos problemas. Necesito que reacciones.»', effects: VOICE[p.personality] === 'serio' ? [M(2), B(-2)] : [M(-4), B(-5)] },
    ],
    answer(c, p, ch) {
      if (ch === 'charla') { apply(p, 3, 8); return 'Gracias por escucharme. Me ha venido bien.'; }
      if (ch === 'descanso') { apply(p, 2, 5); p.fitness = Math.min(100, p.fitness + 8); return 'Se lo agradezco. Vuelvo con otra cara.'; }
      if (VOICE[p.personality] === 'serio') { apply(p, -2, 2); return 'Tiene razón. Me pondré las pilas.'; }
      apply(p, -5, -4);
      return 'Ya veo que no se puede hablar con usted.';
    },
    ignored: (_c, p) => apply(p, -4, -3),
  },
  oferta: {
    priority: 3, cooldown: 6, fact: 'ha llegado una oferta de otro club por él',
    when: (c, p) => c.offers.some((o) => o.playerId === p.id),
    text: (c, p) => say(c, p, 'oferta', {
      serio: ['Me han llegado rumores de una oferta. Quería oírlo de usted.'],
      directo: ['Sé que hay una oferta por mí. Si el club no me valora, que lo diga.'],
      cercano: ['Míster, ¿es verdad lo de la oferta? Me ha pillado por sorpresa.'],
    }),
    options: (_c, p) => {
      const stay = p.personality === 'ambicioso' ? [B(1), M(-4)] : ['leal', 'lider', 'profesional'].includes(p.personality) ? [B(6), M(4)] : [B(3), M(1)];
      const go = p.personality === 'ambicioso' ? [B(4), M(4)] : p.personality === 'leal' ? [B(-8), M(-8)] : [B(-3), M(-2)];
      return [
        { id: 'quedate', label: 'Decirle que no se va', desc: '«No te vas a ningún sitio.» (No es una promesa formal.)', effects: stay },
        { id: 'club', label: 'Que lo decida el club', desc: '«Eso lo estudiará el club. Tú céntrate en jugar.»', effects: [B(p.personality === 'leal' ? -5 : -2)] },
        { id: 'puerta', label: 'Abrirle la puerta', desc: '«Si quieres irte, no te retendré.»', effects: go },
      ];
    },
    answer(_c, p, ch) {
      if (ch === 'quedate') {
        if (p.personality === 'ambicioso') { apply(p, 1, -4); return 'Ya… Es que era una buena oportunidad.'; }
        if (['leal', 'lider', 'profesional'].includes(p.personality)) { apply(p, 6, 4); return 'Es lo que quería oír. Aquí estoy feliz.'; }
        apply(p, 3, 1); return 'Vale, míster. Me quedo tranquilo.';
      }
      if (ch === 'club') { shiftBond(p, p.personality === 'leal' ? -5 : -2); return 'Entendido.'; }
      if (p.personality === 'ambicioso') { apply(p, 4, 4); return 'Gracias por entenderlo, míster. Lo valoro.'; }
      if (p.personality === 'leal') { apply(p, -8, -8); return '¿Así de fácil? Pensaba que contaba conmigo.'; }
      apply(p, -3, -2); return 'Vaya. Me lo pensaré.';
    },
    ignored: (_c, p) => apply(p, -3),
  },
  oportunidad: {
    priority: 2, cooldown: 99, fact: 'es joven y acaba de jugar su primer partido de la temporada como titular',
    when: (_c, p, x) => p.age <= 21 && x.started.has(p.id) && p.season.apps === 1,
    text: (c, p) => say(c, p, 'oportunidad', {
      serio: ['Gracias por la oportunidad, míster. Seguiré trabajando.'],
      directo: ['Por fin. Ya sabe que puedo jugar a este nivel.'],
      cercano: ['¡No me lo creo todavía! Gracias por confiar en mí, míster.'],
    }),
    options: () => [
      { id: 'animar', label: 'Animarle', desc: '«Te lo has ganado. Disfrútalo.»', effects: [B(4), M(4)] },
      { id: 'suelo', label: 'Pedirle los pies en el suelo', desc: '«Bien, pero esto es el principio. Mañana, a entrenar como siempre.»', effects: [pos('Mejor forma'), M(-2)] },
    ],
    answer(_c, p, ch) {
      if (ch === 'animar') { apply(p, 4, 4); return '¡Gracias, míster! No le voy a fallar.'; }
      p.form = clamp(p.form + 0.2, 4, 9.5); moraleOne(p, -2);
      return 'Entendido. Mañana el primero en llegar.';
    },
    ignored: (_c, p) => apply(p, -2),
  },
  capitan: {
    priority: 3, cooldown: 8, fact: 'es el capitán y avisa de que el vestuario está bajo de ánimo',
    when: (c, p) => p.id === userClub(c).captainId && teamMorale(userClub(c).squad) <= 45,
    text: (c, p) => say(c, p, 'capitan', {
      serio: ['Míster, el grupo está tocado. Creo que necesita oír algo de usted.'],
      directo: ['El vestuario está que arde. Alguien tiene que dar un golpe en la mesa.'],
      cercano: ['Míster, a los chavales se les ve bajos de ánimo. ¿Hacemos algo?'],
    }),
    options: () => [
      { id: 'grupo', label: 'Hablar con todo el grupo', desc: '«Mañana, antes de entrenar, nos reunimos todos.»', effects: [pos('Vestuario +3'), B(2)] },
      { id: 'confio', label: 'Pedirle que lo gestione él', desc: '«Tú eres el capitán. Confío en ti para levantarlos.»', effects: [B(4), M(4), pos('Vestuario +1')] },
      { id: 'excusas', label: 'Sin excusas', desc: '«Aquí no hay excusas. A trabajar.»', effects: [neg('Vestuario −2'), B(-3)] },
    ],
    answer(c, p, ch) {
      if (ch === 'grupo') { moraleAll(c, 3); shiftBond(p, 2); return 'Bien. Les vendrá bien escucharle.'; }
      if (ch === 'confio') { apply(p, 4, 4); moraleAll(c, 1); return 'Cuente conmigo. Yo me encargo.'; }
      moraleAll(c, -2); shiftBond(p, -3);
      return 'Como quiera. Yo se lo transmito.';
    },
    ignored: (_c, p) => apply(p, -4),
  },
};

// ——— Tras cada partido de liga ———
/**
 * Caducan las conversaciones sin respuesta, el vínculo tira de la moral y escriben (como mucho) dos jugadores nuevos.
 * `c.md` es la jornada recién jugada.
 */
export function vestuarioTick(c: Career, r: MatchResult, recovered: Set<string>, last: boolean) {
  const sq = userClub(c).squad;
  const now = abs(c);
  // Hilos de quien ya no está
  if (c.chats) for (const id of Object.keys(c.chats)) if (!sq.some((p) => p.id === id)) delete c.chats[id];
  // Sin respuesta: lo de esta temporada pesa; lo de la anterior se olvida
  for (const p of sq) {
    const t = c.chats?.[p.id];
    if (!t?.prompt) continue;
    if (Math.floor(t.prompt.at / 100) !== c.season) { delete t.prompt; continue; }
    if (t.prompt.expires > now) continue;
    TOPICS[t.prompt.topic].ignored(c, p);
    post(c, p, 'nota', 'Sin respuesta del míster.');
    delete t.prompt;
  }
  // Quien confía en ti tira hacia arriba; quien no, hacia abajo
  for (const p of sq) { const b = bondOf(p); if (b >= 75) moraleOne(p, 1); else if (b <= 25) moraleOne(p, -1); }
  if (last) return; // en la última jornada nadie abre conversación: no habría tiempo de contestar

  const side = r.home === c.clubId ? 'home' : 'away';
  const scored = new Map<string, number>();
  for (const e of r.events) if (e.type === 'gol' && e.side === side && e.playerId) scored.set(e.playerId, (scored.get(e.playerId) ?? 0) + 1);
  const x: Ctx = { now, started: new Set(r.lineups[side]), scored, recovered };
  const open = sq.filter((p) => c.chats?.[p.id]?.prompt).length;
  const cands: { p: Player; topic: ChatTopic; prio: number }[] = [];
  for (const p of sq) {
    const t = c.chats?.[p.id];
    if (t?.prompt) continue;
    const lastAny = Math.max(-999, ...Object.values(t?.last ?? {}).map(Number));
    if (now - lastAny < SPACING) continue;
    for (const [topic, def] of Object.entries(TOPICS) as [ChatTopic, Topic][]) {
      const prev = t?.last?.[topic];
      if (prev !== undefined && (def.cooldown >= 99 ? Math.floor(prev / 100) === c.season : now - prev < def.cooldown)) continue;
      if (def.when(c, p, x)) { cands.push({ p, topic, prio: def.priority }); break; }
    }
  }
  // Más urgentes primero; a igualdad, se oye antes a los de más peso en el equipo
  cands.sort((a, b) => b.prio - a.prio || b.p.ovr - a.p.ovr || a.p.id.localeCompare(b.p.id));
  for (const { p, topic } of cands.slice(0, Math.max(0, Math.min(MAX_NEW, MAX_OPEN - open)))) {
    const def = TOPICS[topic];
    const m = post(c, p, 'jugador', def.text(c, p, x), now);
    const t = threadOf(c, p.id);
    t.prompt = { topic, at: now, expires: now + TTL };
    t.unread = true;
    t.last = { ...t.last, [topic]: now };
    c.narratives.push({ id: `r-${m.id}-${now}`, kind: 'mensaje', target: 'chat', targetId: m.id, facts: messageFacts(c, p, def.fact, m.text) });
  }
}

/** Hechos para que la IA dé voz al mensaje: quién escribe, por qué y el texto base (sin añadir datos). */
function messageFacts(c: Career, p: Player, fact: string, text: string) {
  return {
    jugador: { nombre: p.name, edad: p.age, puesto: p.pos, personalidad: p.personality, moral: p.morale, vinculo: bondLabel(bondOf(p)).text, goles: p.season.goals },
    situacion: fact, texto: text, club: userClub(c).name, mister: c.manager,
    recuerdos: memoryFacts(c).recuerdos.filter((m) => m.quien === p.name),
  };
}

// ——— Respuestas y charlas del míster ———
const player = (c: Career, id: string) => userClub(c).squad.find((p) => p.id === id);

/** Responder al mensaje pendiente de un jugador. */
/** Respuestas posibles al mensaje pendiente, con lo que vale cada una ahora mismo (credibilidad, promesas en curso…). */
export function replyOptions(c: Career, playerId: string): EventChoice[] {
  const t = c.chats?.[playerId], p = player(c, playerId);
  return t?.prompt && p ? TOPICS[t.prompt.topic].options(c, p) : [];
}

export function answerChat(career: Career, playerId: string, choiceId: string): TxResult {
  const t = career.chats?.[playerId];
  const opt = replyOptions(career, playerId).find((o) => o.id === choiceId);
  if (!t?.prompt || !opt) return { career, ok: false, msg: 'Ese mensaje ya no espera respuesta.' };
  if (opt.disabled) return { career, ok: false, msg: opt.disabled };
  const c = structuredClone(career);
  const p = player(c, playerId)!;
  const th = threadOf(c, playerId);
  const topic = th.prompt!.topic;
  delete th.prompt;
  post(c, p, 'mister', opt.desc.replace(/^«|»(\s*\(.*\))?$/g, ''));
  const reply = TOPICS[topic].answer(c, p, choiceId);
  post(c, p, 'jugador', reply);
  th.unread = false;
  return { career: c, ok: true, msg: reply };
}

export type TalkKind = 'elogiar' | 'exigir' | 'interesarse';
export const TALKS: { id: TalkKind; label: string; desc: string }[] = [
  { id: 'interesarse', label: 'Preguntarle cómo está', desc: 'Te cuenta qué le preocupa. Siempre suma algo.' },
  { id: 'elogiar', label: 'Elogiarle', desc: 'Si está rindiendo, le llega. Si no, suena a vacío.' },
  { id: 'exigir', label: 'Exigirle más', desc: 'A los competitivos les pica para bien; a otros les hunde.' },
];

export const talksLeft = (c: Career) => (c.talks?.at === abs(c) ? Math.max(0, MAX_TALKS - c.talks.used) : MAX_TALKS);

export function talkBlocker(c: Career, playerId: string): string | null {
  if (c.phase !== 'season') return 'Ahora no es momento';
  const t = c.chats?.[playerId];
  if (t?.prompt) return 'Primero contesta a su mensaje';
  if (t?.last?.charla === abs(c)) return 'Ya has hablado con él esta jornada';
  if (!talksLeft(c)) return `Ya has tenido ${MAX_TALKS} charlas esta jornada`;
  return null;
}

/** Charla que abre el míster (como mucho dos por jornada y una por jugador). */
export function talkTo(career: Career, playerId: string, kind: TalkKind): TxResult {
  const blocked = player(career, playerId) ? talkBlocker(career, playerId) : 'Jugador no encontrado';
  if (blocked) return { career, ok: false, msg: blocked };
  const c = structuredClone(career);
  const p = player(c, playerId)!;
  const now = abs(c);
  c.talks = { at: now, used: (c.talks?.at === now ? c.talks.used : 0) + 1 };
  const t = threadOf(c, p.id);
  t.last = { ...t.last, charla: now };
  let reply: string;
  if (kind === 'interesarse') {
    post(c, p, 'mister', vary(c, 'talk:interesarse', ['¿Cómo estás? ¿Todo bien?', '¿Qué tal te encuentras estos días?', 'Pasaba a preguntarte cómo lo llevas.']));
    apply(p, 2, 2);
    const bench = benchRun(c, p.id);
    reply = p.out?.kind === 'lesion' ? 'Con ganas de volver. La recuperación se hace larga.'
      : p.morale < 40 && bench >= 2 ? 'Sinceramente, no muy bien. Necesito jugar, míster.'
      : p.contract <= 1 && p.age <= 30 ? 'Bien, aunque me preocupa no saber qué pasará con mi contrato.'
      : bondOf(p) <= 30 ? 'Bien. Tirando.'
      : p.morale >= 70 ? 'Mejor que nunca, míster. Con muchas ganas.'
      : 'Tirando. Con ganas de aportar más.';
  } else if (kind === 'elogiar') {
    post(c, p, 'mister', vary(c, 'talk:elogiar', ['Buen trabajo estos días. Sigue así.', 'Te estoy viendo muy bien. Enhorabuena.', 'Quería decirte que estoy contento contigo.']));
    if (p.form >= 6.8) { apply(p, 3, 5); reply = say(c, p, 'talk-elogio', { serio: ['Gracias, míster. Seguiré igual.'], directo: ['Ya era hora de que alguien lo dijera.'], cercano: ['¡Gracias! Me da mucha confianza oírle.'] }); }
    else { apply(p, -1, 1); reply = 'Gracias… aunque sé que no estoy en mi mejor momento.'; }
  } else {
    post(c, p, 'mister', vary(c, 'talk:exigir', ['Necesito más de ti. Mucho más.', 'Así no nos vale. Quiero otra versión tuya.', 'Tienes mucho más dentro. Sácalo.']));
    if (demanding(p)) { p.form = clamp(p.form + 0.3, 4, 9.5); apply(p, -1, -2); reply = 'Entendido. Lo verá en el campo.'; }
    else if (p.personality === 'temperamental') { apply(p, -5, -8); reply = '¿Exigirme a mí? Hable con los demás también.'; }
    else { p.form = clamp(p.form + 0.2, 4, 9.5); apply(p, -2, -4); reply = 'Vale, míster. Lo intentaré.'; }
  }
  post(c, p, 'jugador', reply);
  t.unread = false;
  return { career: c, ok: true, msg: reply };
}

// ——— Lectura para la interfaz ———
export const awaitingReply = (c: Career) => userClub(c).squad.filter((p) => c.chats?.[p.id]?.prompt).length;
export const unreadChats = (c: Career) => userClub(c).squad.filter((p) => c.chats?.[p.id]?.unread).length;
/** Jornadas que le quedan a un mensaje para contestarlo (incluida la próxima). */
export const replyLeft = (c: Career, playerId: string) => {
  const pr = c.chats?.[playerId]?.prompt;
  return pr ? Math.max(1, pr.expires - (abs(c) - 1)) : 0;
};
