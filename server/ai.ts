// Proveedor de narrativa IA (servidor). La clave nunca sale de aquí.
// El motor del juego envía hechos estructurados; la IA solo redacta texto (o inventa dilemas
// con efectos de un catálogo cerrado), que se valida antes de devolverse. Si algo falla, el cliente conserva lo suyo.
import Anthropic from '@anthropic-ai/sdk';
import { DILEMMA_ROLES, DILEMMA_TOPICS, EFFECTS, EFFECT_KEYS, validateDilemma, type Dilemma } from '../src/game/dilemmas';

export const NARRATIVE_KINDS = ['cronica', 'noticia', 'evento', 'temporada', 'mensaje'] as const;
export type NarrativeKind = (typeof NARRATIVE_KINDS)[number];
export interface Narrative { title: string; body: string; quote?: string; options?: { label: string; desc: string }[] }

// Por defecto, el modelo económico: textos cortos y muy guiados por hechos no necesitan más.
export const DEFAULT_MODEL = 'claude-haiku-5-5';
const model = () => process.env.AI_MODEL || DEFAULT_MODEL;
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY && process.env.AI_DISABLED !== '1';
export const aiStatus = () => ({ ai: aiEnabled(), model: aiEnabled() ? model() : null });

const SYSTEM = `Eres el redactor jefe de «El Área», un diario deportivo español ficticio que cubre la Liga Meridional, una liga de fútbol ficticia. Escribes en español de España, con estilo periodístico deportivo: vivo, concreto y con ritmo.

Reglas inquebrantables:
- Usa EXCLUSIVAMENTE los hechos del JSON recibido. No inventes resultados, marcadores, goleadores, minutos, fichajes, lesiones, cifras económicas, clasificaciones ni nombres.
- Si mencionas un marcador, debe ser exactamente el del campo "marcador".
- Puedes aportar color (ambiente, emociones, interpretación), nunca datos nuevos verificables.
- El tono sigue al contexto: rachas negativas o "animo" crítico/crisis → prensa dura; euforia → entusiasmo; caja en negativo → preocupación económica.
- Todos los clubes y jugadores son ficticios. No menciones clubes, ligas ni futbolistas reales.
- Si el JSON incluye «memoria» o «palabra» (promesas del entrenador, su credibilidad y recuerdos de jugadores, junta o afición), úsala para dar continuidad: cita a los protagonistas por su nombre y respeta el estado exacto de cada promesa (activa, cumplida o incumplida). No inventes promesas ni recuerdos.
- No escribas cifras ni nombres propios que no estén en el JSON: el texto se contrasta con el estado del juego y se descarta si los contradice.
- Texto plano: sin markdown, sin emojis, sin listas. Separa párrafos con una línea en blanco.`;

const INSTRUCTIONS: Record<NarrativeKind, string> = {
  cronica: 'Escribe la crónica del partido. "title": titular con gancho (máx. 90 caracteres). "body": 2-3 párrafos (máx. 140 palabras) que cuenten el partido usando solo goles, minutos, estadísticas y contexto dados. Si hay "reencuentro", el míster se cruzaba con un club de su pasado: menciónalo con lo que diga ese campo. "quote": una frase breve y verosímil del entrenador, coherente con el ánimo.',
  noticia: 'Escribe una noticia breve sobre el "tema" indicado. "title": titular (máx. 90 caracteres). "body": 1-2 párrafos (máx. 110 palabras). "quote": opcional, una frase del protagonista o del entrenador si encaja.',
  evento: 'Reescribe esta situación del club como una filtración de prensa o un aviso del director deportivo, con tensión. "title": titular corto (máx. 70 caracteres). "body": 2-4 frases (máx. 80 palabras) que planteen el dilema sin decidir por el entrenador, sin enumerar las opciones y sin añadir cifras. Deja "quote" vacío. "opciones": reescribe cada una de las "opciones", en el mismo orden y sin quitar ni añadir ninguna: "label" es la decisión del entrenador en infinitivo (máx. 50 caracteres) y "desc" lo que supone (máx. 140 caracteres), fiel a su "detalle" y a sus "efectos" pero sin cifras.',
  mensaje: '',
  temporada: 'Escribe el reportaje de cierre de temporada. "title": titular (máx. 90 caracteres). "body": 3 párrafos (máx. 170 palabras) con balance, protagonistas y lo que viene. "quote": opcional, del entrenador.',
};

const TEXT = { type: 'string' } as const;
const SCHEMA = {
  type: 'object',
  properties: { title: TEXT, body: TEXT, quote: TEXT },
  required: ['title', 'body', 'quote'],
  additionalProperties: false,
};
const EVENT_SCHEMA = {
  type: 'object',
  properties: {
    title: TEXT, body: TEXT, quote: TEXT,
    opciones: { type: 'array', items: { type: 'object', properties: { label: TEXT, desc: TEXT }, required: ['label', 'desc'], additionalProperties: false } },
  },
  required: ['title', 'body', 'quote', 'opciones'],
  additionalProperties: false,
};

// ——— Mensajes de jugadores al míster: la IA solo les da voz propia ———
const CHAT_SYSTEM = `Escribes los mensajes que los futbolistas de MÍSTER, un juego de gestión de fútbol ambientado en una liga ficticia, envían a su entrenador por el móvil. Español de España, registro oral y natural.

Reglas inquebrantables:
- Reescribe el "texto" con la voz del jugador según su "personalidad", su "moral" y su "vinculo" con el entrenador, sin cambiar lo que pide ni lo que cuenta la "situacion".
- No añadas hechos: ni cifras, ni nombres propios, ni resultados, ni lesiones, ni ofertas que no estén en el JSON.
- Si hay "recuerdos" con este jugador, puedes aludir a ellos con naturalidad, sin inventar nada.
- Habla en primera persona y trata al entrenador de usted o de «míster».
- Una a tres frases, máximo 240 caracteres. Texto plano, sin emojis ni markdown.`;
const MESSAGE_SCHEMA = { type: 'object', properties: { texto: TEXT }, required: ['texto'], additionalProperties: false };

/** Mensaje de un jugador reescrito: corto y sin datos que el motor no haya dado. */
export function checkMessage(raw: unknown, facts: Record<string, unknown>): Narrative | string {
  const t = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).texto : undefined;
  if (typeof t !== 'string') return 'falta el texto';
  const body = clean(t).replace(/^[«"“]|[»"”]$/g, '');
  if (body.length < 10 || body.length > 300) return 'longitud no válida';
  return contradiction(body, facts) ?? { title: '', body };
}

// ——— Dilemas nuevos: la IA inventa la situación; los efectos salen de un catálogo cerrado ———
// A favor y en contra van en listas separadas: el propio formato obliga a ponerle precio a cada decisión.
const POS_KEYS = EFFECT_KEYS.filter((k) => EFFECTS[k].tone === 'pos');
const NEG_KEYS = EFFECT_KEYS.filter((k) => EFFECTS[k].tone === 'neg');
const DILEMMA_SYSTEM = `Eres el guionista de MÍSTER, un juego de gestión de fútbol ambientado en la Liga Meridional, una liga ficticia. Escribes en español de España, con frases cortas y concretas, como un buen redactor deportivo.

Reglas inquebrantables:
- Inventas situaciones del día a día de un club (vestuario, junta, prensa, afición, dinero, cantera), pero solo con los protagonistas del JSON: no inventes nombres propios de personas, clubes, marcas ni lugares.
- No escribas cifras de ningún tipo (dinero, porcentajes, medias, minutos ni resultados): las consecuencias las calcula el juego.
- Todos los clubes y jugadores son ficticios. No menciones clubes, ligas ni futbolistas reales.
- Texto plano: sin markdown ni emojis.`;

const DILEMMA_INSTRUCTION = `Inventa un dilema nuevo para el despacho del entrenador a partir de la "pista" (tema y protagonista sugeridos), adaptado al momento del club (racha, junta, afición, vestuario y memoria) y distinto de los titulares de "recientes".
- Si interviene un jugador, elige el que mejor encaje con la situación, no siempre el primero de la lista.
- No prometas nada concreto (minutos, titularidades, fichajes ni puntos): esas promesas las gestionan otros eventos del juego.
- "tema": sección de la Gaceta (${DILEMMA_TOPICS.join(', ')}). "protagonista": quién plantea el asunto (${DILEMMA_ROLES.join(', ')}).
- "jugador": nombre exacto de uno de "jugadores" si el protagonista es un jugador o si alguna opción usa jugador_mas o jugador_menos; si no, cadena vacía.
- "title": titular (máx. 80 caracteres). "body": la situación en 2-3 frases (máx. 70 palabras), con tensión, sin decidir por el entrenador ni enumerar las opciones.
- "opciones": 2 o 3 decisiones claramente distintas. Cada una con "label" (en infinitivo, máx. 50 caracteres), "desc" (qué supone, máx. 140 caracteres), "result" (lo que pasa después de decidir, máx. 200 caracteres; cuenta solo consecuencias que estén entre sus efectos: sin efecto de junta no menciones la junta, el palco ni al presidente, y lo mismo con la afición, el vestuario, la caja y el físico) y "headline" (titular de periódico tras la decisión, máx. 80 caracteres y distinto de "title").
- Toda decisión tiene un precio: en cada opción, "a_favor" lleva 1 o 2 efectos positivos y "en_contra" 1 o 2 negativos (entre los dos, 2 o 3 efectos), que encajen con lo que cuentas y sin subir y bajar lo mismo.
Efectos a favor (no hay otros; la magnitud la fija el juego):
${POS_KEYS.map((k) => `- ${k}: ${EFFECTS[k].hint}`).join('\n')}
Efectos en contra:
${NEG_KEYS.map((k) => `- ${k}: ${EFFECTS[k].hint}`).join('\n')}`;

const DILEMMA_SCHEMA = {
  type: 'object',
  properties: {
    tema: { type: 'string', enum: [...DILEMMA_TOPICS] },
    protagonista: { type: 'string', enum: [...DILEMMA_ROLES] },
    jugador: TEXT, title: TEXT, body: TEXT,
    opciones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: TEXT, desc: TEXT, result: TEXT, headline: TEXT,
          a_favor: { type: 'array', items: { type: 'string', enum: POS_KEYS } },
          en_contra: { type: 'array', items: { type: 'string', enum: NEG_KEYS } },
        },
        required: ['label', 'desc', 'result', 'headline', 'a_favor', 'en_contra'],
        additionalProperties: false,
      },
    },
  },
  required: ['tema', 'protagonista', 'jugador', 'title', 'body', 'opciones'],
  additionalProperties: false,
};

// ——— Validador canónico: la IA redacta, pero no puede contradecir al motor ———
const NUM_RE = /\d+(?:[.,]\d+)?/g;
const normNum = (x: string) => String(parseFloat(x.replace(',', '.')));
/** Números «de oficio» que no hace falta que estén en los hechos (los 90 minutos, los 3 puntos, el once…). */
const FREE_NUMBERS = new Set(['0', '1', '2', '3', '11', '45', '90']);
/** Palabras con mayúscula que no son nombres del mundo del juego. */
const FREE_WORDS = new Set(['el', 'la', 'los', 'las', 'liga', 'meridional', 'área', 'míster', 'mister', 'don', 'doña']);

/** Todo lo que el motor afirma en los hechos: sus cifras y su vocabulario (para nombres propios). */
function canon(facts: unknown) {
  const nums = new Set<string>(), words = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      for (const x of [String(v), v.toFixed(1), v.toFixed(2), String(Math.round(v))]) nums.add(normNum(x));
    } else if (typeof v === 'string') {
      for (const m of v.matchAll(NUM_RE)) nums.add(normNum(m[0]));
      for (const w of v.match(/[\p{L}'’]+/gu) ?? []) words.add(w.toLowerCase());
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(facts);
  return { nums, words };
}

/** Motivo por el que el texto contradice los hechos (cifras o nombres que el motor no ha dado), o null. */
export function contradiction(text: string, facts: Record<string, unknown>): string | null {
  const { nums, words } = canon(facts);
  // Minutos de añadido («90+4'»): cuenta el minuto real
  let rest = text.replace(/(\d{2})\s?\+\s?(\d{1,2})/g, (_m, a, b) => ` ${Number(a) + Number(b)} `);
  for (const m of rest.matchAll(NUM_RE)) {
    const n = normNum(m[0]);
    if (!FREE_NUMBERS.has(n) && !nums.has(n)) return `cifra no respaldada: ${m[0]}`;
  }
  // Nombres propios: dos o más palabras seguidas con mayúscula (en castellano, fuera de inicio de frase, casi siempre nombres).
  // Un salto de línea separa titular, cuerpo y opciones: cuenta como fin de frase (antes unía «…Castrillo» con «Un…»).
  rest = text.replace(/[«»"“”()]/g, ' ').replace(/\s*\n\s*/g, '. ');
  for (const m of rest.matchAll(/(?:^|[^\p{L}])((?:\p{Lu}[\p{L}'’-]*\s+)+\p{Lu}[\p{L}'’-]*)/gu)) {
    const before = rest.slice(0, m.index! + m[0].length - m[1].length).trimEnd();
    const sentenceStart = before === '' || /[.!?¡¿:\n]$/.test(before);
    const seq = m[1].split(/\s+/).slice(sentenceStart ? 1 : 0);
    // Al empezar frase la primera palabra puede ir en mayúscula sin ser un nombre («Pedro Gómez salva…» deja «Gómez»)
    if (seq.length < (sentenceStart ? 1 : 2)) continue;
    const unknown = seq.find((w) => !FREE_WORDS.has(w.toLowerCase()) && !words.has(w.toLowerCase().replace(/[-’']+$/, '')));
    if (unknown) return `nombre no respaldado: ${seq.join(' ')}`;
  }
  return null;
}

const clean = (s: string) => s.replace(/[*#`_]/g, '').replace(/\r/g, '').trim();

/** Marcadores intermedios reales (en los dos órdenes), a partir de los goles con su equipo y los nombres de local y visitante. */
export function scoreTimeline(facts: Record<string, unknown>): string[] {
  const goals = Array.isArray(facts.goles) ? (facts.goles as { equipo?: unknown }[]) : [];
  const home = facts.homeTeam, away = facts.awayTeam;
  if (typeof home !== 'string' || typeof away !== 'string') return [];
  let h = 0, a = 0;
  const out: string[] = [];
  for (const g of goals) {
    if (g?.equipo === home) h++; else if (g?.equipo === away) a++; else continue;
    out.push(`${h}-${a}`, `${a}-${h}`);
  }
  return out;
}

/** Opciones de evento reescritas: mismas que pidió el juego, con longitudes razonables y sin datos inventados. */
function checkOptions(given: unknown, facts: Record<string, unknown>): Narrative['options'] | string {
  const asked = Array.isArray(facts.opciones) ? facts.opciones.length : 0;
  if (!Array.isArray(given) || given.length !== asked) return `se esperaban ${asked} opciones`;
  const opts = given.map((o) => ({ label: clean(String(o?.label ?? '')), desc: clean(String(o?.desc ?? '')) }));
  if (opts.some((o) => o.label.length < 3 || o.label.length > 60 || o.desc.length < 8 || o.desc.length > 170)) return 'opción de longitud no válida';
  return contradiction(opts.map((o) => `${o.label}\n${o.desc}`).join('\n'), facts) ?? opts;
}

/** Valida la salida de la IA: el texto limpio, o el motivo por el que no es utilizable. */
export function checkNarrative(raw: unknown, facts: Record<string, unknown>): Narrative | string {
  if (!raw || typeof raw !== 'object') return 'no es un objeto';
  const { title, body, quote, opciones } = raw as Record<string, unknown>;
  if (typeof title !== 'string' || typeof body !== 'string') return 'faltan el titular o el cuerpo';
  const t = clean(title), b = clean(body);
  if (t.length < 8 || t.length > 160 || b.length < 40 || b.length > 1800) return 'longitud no válida';
  const q = typeof quote === 'string' ? clean(quote).replace(/^[«"“]|[»"”]$/g, '') : '';
  if (q.length > 320) return 'cita demasiado larga';
  // Guardia factual: cualquier marcador citado debe ser el oficial o uno por el que pasó el partido de verdad.
  if (typeof facts.marcador === 'string') {
    const m = facts.marcador.match(/(\d+)-(\d+)/);
    if (m) {
      const ok = new Set([`${m[1]}-${m[2]}`, `${m[2]}-${m[1]}`, ...scoreTimeline(facts)]);
      const cited = [...`${t}\n${b}`.matchAll(/(?<![\d-])(\d{1,2})\s?[-–]\s?(\d{1,2})(?![\d-])/g)].map((x) => `${x[1]}-${x[2]}`);
      const wrong = cited.find((s) => !ok.has(s));
      if (wrong) return `marcador distinto: ${wrong}`;
    }
  }
  // Guardia canónica: ninguna cifra ni nombre propio fuera de lo que dice el motor
  const bad = contradiction(`${t}\n${b}\n${q}`, facts);
  if (bad) return bad;
  const out: Narrative = { title: t, body: b, quote: q || undefined };
  // Opciones reescritas (solo en eventos): si no cuadran se quedan las del juego, y el resto del texto vale igual
  if (opciones !== undefined && Array.isArray(facts.opciones)) {
    const opts = checkOptions(opciones, facts);
    if (typeof opts !== 'string') out.options = opts;
  }
  return out;
}

/** Valida la salida de la IA. Devuelve null si no es utilizable. */
export function validateNarrative(raw: unknown, facts: Record<string, unknown>): Narrative | null {
  const r = checkNarrative(raw, facts);
  return typeof r === 'string' ? null : r;
}

/** Valida un dilema inventado: forma y equilibrio (catálogo cerrado) y ningún nombre ni cifra fuera de los hechos. */
export function checkDilemma(raw: unknown, facts: Record<string, unknown>): Dilemma | string {
  if (!raw || typeof raw !== 'object') return 'no es un objeto';
  const r = raw as Record<string, unknown>;
  const names = Array.isArray(facts.jugadores) ? facts.jugadores.map((j) => String((j as { nombre?: unknown })?.nombre ?? '')) : [];
  const choices = Array.isArray(r.opciones)
    ? r.opciones.map((o: Record<string, unknown>) => ({
      label: o?.label, desc: o?.desc, result: o?.result, headline: o?.headline,
      effects: [...(Array.isArray(o?.a_favor) ? o.a_favor : []), ...(Array.isArray(o?.en_contra) ? o.en_contra : [])],
    }))
    : r.opciones;
  const d = validateDilemma({ topic: r.tema, role: r.protagonista, player: r.jugador, title: r.title, body: r.body, choices }, names);
  if (typeof d === 'string') return d;
  return contradiction([d.title, d.body, ...d.choices.flatMap((c) => [c.label, c.desc, c.result, c.headline])].join('\n'), facts) ?? d;
}

let client: Anthropic | null = null;
const cache = new Map<string, Narrative>();
const inflight = new Map<string, Promise<Narrative | null>>();

/** Consumo acumulado desde el arranque (se registra en consola para vigilar el coste). */
export const usage = { calls: 0, inputTokens: 0, outputTokens: 0, rejected: 0 };
/** Métricas por tipo de texto: llamadas, descartes por validación, fallos de la API y latencia acumulada (ms). Sin claves ni hechos. */
export const usageByKind: Record<string, { calls: number; rejected: number; failed: number; ms: number }> = {};
const kindStats = (kind: string) => (usageByKind[kind] ??= { calls: 0, rejected: 0, failed: 0, ms: 0 });

function reject(kind: string, reason: string) {
  usage.rejected++;
  kindStats(kind).rejected++;
  console.warn(`[ia] ${kind}: salida descartada por validación: ${reason} (${usage.rejected} desde el arranque)`);
}

/**
 * `allowCall` solo se consulta cuando hay que llamar de verdad al modelo (no en aciertos de caché
 * ni si la misma petición ya está en curso): ahí se aplican los presupuestos.
 */
export function narrate(kind: NarrativeKind, facts: Record<string, unknown>, allowCall: () => boolean = () => true): Promise<Narrative | null> {
  if (!aiEnabled()) return Promise.resolve(null);
  const key = `${model()}|${kind}|${JSON.stringify(facts)}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(key);
  if (!p) {
    if (!allowCall()) return Promise.resolve(null);
    p = generate(kind, facts)
      .then((n) => {
        if (n) {
          cache.set(key, n);
          if (cache.size > 500) cache.delete(cache.keys().next().value!);
        }
        return n;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

async function generate(kind: NarrativeKind, facts: Record<string, unknown>): Promise<Narrative | null> {
  if (kind === 'mensaje') {
    const raw = await callModel(kind, CHAT_SYSTEM, `Hechos del motor del juego (JSON):
${JSON.stringify(facts)}`, MESSAGE_SCHEMA);
    if (raw === null) return null;
    const out = checkMessage(raw, facts);
    if (typeof out === 'string') { reject(kind, out); return null; }
    return out;
  }
  const raw = await callModel(kind, SYSTEM, `${INSTRUCTIONS[kind]}\n\nHechos del motor del juego (JSON):\n${JSON.stringify(facts)}`, kind === 'evento' ? EVENT_SCHEMA : SCHEMA);
  if (raw === null) return null;
  const out = checkNarrative(raw, facts);
  if (typeof out === 'string') { reject(kind, out); return null; }
  if (kind === 'evento' && !out.options) {
    const why = checkOptions((raw as Record<string, unknown>).opciones, facts);
    console.warn(`[ia] evento: se conservan las opciones del juego (${typeof why === 'string' ? why : 'sin opciones'})`);
  }
  return out;
}

/** Un dilema nuevo para la reserva del juego. Sin caché: los mismos hechos no deben repetir dilema. */
export async function inventDilemma(facts: Record<string, unknown>, allowCall: () => boolean = () => true): Promise<Dilemma | null> {
  if (!aiEnabled() || !allowCall()) return null;
  const raw = await callModel('dilema', DILEMMA_SYSTEM, `${DILEMMA_INSTRUCTION}\n\nHechos del motor del juego (JSON):\n${JSON.stringify(facts)}`, DILEMMA_SCHEMA);
  if (raw === null) return null;
  const d = checkDilemma(raw, facts);
  if (typeof d === 'string') { reject('dilema', d); return null; }
  return d;
}

/** Una llamada al modelo con salida JSON estructurada. Devuelve el JSON o null si algo falla (nunca lanza). */
async function callModel(kind: string, system: string, prompt: string, schema: Record<string, unknown>): Promise<unknown | null> {
  client ??= new Anthropic({ maxRetries: 1 });
  const m = model();
  const modern = /^claude-(opus|sonnet|haiku|fable)-5/.test(m);
  const fallback = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(m);
  const st = kindStats(kind), t0 = Date.now();
  try {
    const msg = await client.beta.messages.create(
      {
        model: m,
        max_tokens: 4000,
        system,
        messages: [{ role: 'user', content: prompt }],
        output_config: { ...(modern ? { effort: 'low' as const } : {}), format: { type: 'json_schema', schema } },
        ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      },
      { timeout: 45_000 },
    );
    const ms = Date.now() - t0;
    usage.calls++;
    usage.inputTokens += msg.usage.input_tokens;
    usage.outputTokens += msg.usage.output_tokens;
    st.calls++;
    st.ms += ms;
    console.log(`[ia] ${kind}: ${msg.usage.input_tokens} in / ${msg.usage.output_tokens} out · ${(ms / 1000).toFixed(1)} s (media ${(st.ms / st.calls / 1000).toFixed(1)} s, ${st.rejected} descartes de ${st.calls}) · ${usage.calls} llamadas, ${usage.inputTokens + usage.outputTokens} tokens desde el arranque`);
    if (msg.stop_reason !== 'end_turn') {
      console.warn(`[ia] ${kind}: stop_reason=${msg.stop_reason}`);
      return null;
    }
    return JSON.parse(msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''));
  } catch (err) {
    st.failed++;
    if (err instanceof Anthropic.AuthenticationError) console.error('[ia] ANTHROPIC_API_KEY no válida: se usa la narrativa local.');
    else if (err instanceof Anthropic.RateLimitError) console.warn('[ia] límite de peticiones alcanzado: narrativa local.');
    else if (err instanceof Anthropic.APIError) console.warn(`[ia] error ${err.status}: ${err.message}`);
    else console.warn('[ia] fallo inesperado:', (err as Error).message);
    return null;
  }
}
