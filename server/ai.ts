// Proveedor de narrativa IA (servidor). La clave nunca sale de aquí.
// El motor del juego envía hechos estructurados; la IA solo redacta texto,
// que se valida antes de devolverse. Si algo falla, el cliente conserva su texto local.
import Anthropic from '@anthropic-ai/sdk';

export const NARRATIVE_KINDS = ['cronica', 'noticia', 'evento', 'temporada'] as const;
export type NarrativeKind = (typeof NARRATIVE_KINDS)[number];
export interface Narrative { title: string; body: string; quote?: string }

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
  cronica: 'Escribe la crónica del partido. "title": titular con gancho (máx. 90 caracteres). "body": 2-3 párrafos (máx. 140 palabras) que cuenten el partido usando solo goles, minutos, estadísticas y contexto dados. "quote": una frase breve y verosímil del entrenador, coherente con el ánimo.',
  noticia: 'Escribe una noticia breve sobre el "tema" indicado. "title": titular (máx. 90 caracteres). "body": 1-2 párrafos (máx. 110 palabras). "quote": opcional, una frase del protagonista o del entrenador si encaja.',
  evento: 'Reescribe esta situación del club como una filtración de prensa o un aviso del director deportivo, con tensión. "title": titular corto (máx. 70 caracteres). "body": 2-4 frases (máx. 80 palabras) que planteen el dilema sin decidir por el entrenador, sin enumerar las opciones y sin añadir cifras. Deja "quote" vacío.',
  temporada: 'Escribe el reportaje de cierre de temporada. "title": titular (máx. 90 caracteres). "body": 3 párrafos (máx. 170 palabras) con balance, protagonistas y lo que viene. "quote": opcional, del entrenador.',
};

const SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, body: { type: 'string' }, quote: { type: 'string' } },
  required: ['title', 'body', 'quote'],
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
  // Nombres propios: dos o más palabras seguidas con mayúscula (en castellano, fuera de inicio de frase, casi siempre nombres)
  rest = text.replace(/[«»"“”()]/g, ' ');
  for (const m of rest.matchAll(/(?:^|[^\p{L}])((?:\p{Lu}[\p{L}'’-]*\s+)+\p{Lu}[\p{L}'’-]*)/gu)) {
    const before = rest.slice(0, m.index! + m[0].length - m[1].length).trimEnd();
    const sentenceStart = before === '' || /[.!?¡¿:\n]$/.test(before);
    const seq = m[1].split(/\s+/).slice(sentenceStart ? 1 : 0);
    if (seq.length < 2) continue;
    const unknown = seq.find((w) => !FREE_WORDS.has(w.toLowerCase()) && !words.has(w.toLowerCase().replace(/[-’']+$/, '')));
    if (unknown) return `nombre no respaldado: ${seq.join(' ')}`;
  }
  return null;
}

/** Valida la salida de la IA. Devuelve null si no es utilizable. */
export function validateNarrative(raw: unknown, facts: Record<string, unknown>): Narrative | null {
  if (!raw || typeof raw !== 'object') return null;
  const { title, body, quote } = raw as Record<string, unknown>;
  if (typeof title !== 'string' || typeof body !== 'string') return null;
  const clean = (s: string) => s.replace(/[*#`_]/g, '').replace(/\r/g, '').trim();
  const t = clean(title), b = clean(body);
  if (t.length < 8 || t.length > 160 || b.length < 40 || b.length > 1800) return null;
  const q = typeof quote === 'string' ? clean(quote).replace(/^[«"“]|[»"”]$/g, '') : '';
  if (q.length > 320) return null;
  // Guardia factual: cualquier marcador citado debe coincidir con el oficial.
  if (typeof facts.marcador === 'string') {
    const m = facts.marcador.match(/(\d+)-(\d+)/);
    if (m) {
      const ok = new Set([`${m[1]}-${m[2]}`, `${m[2]}-${m[1]}`]);
      const cited = [...`${t}\n${b}`.matchAll(/(?<![\d-])(\d{1,2})\s?[-–]\s?(\d{1,2})(?![\d-])/g)].map((x) => `${x[1]}-${x[2]}`);
      if (cited.some((s) => !ok.has(s))) return null;
    }
  }
  // Guardia canónica: ninguna cifra ni nombre propio fuera de lo que dice el motor
  if (contradiction(`${t}\n${b}\n${q}`, facts)) return null;
  return { title: t, body: b, quote: q || undefined };
}

let client: Anthropic | null = null;
const cache = new Map<string, Narrative>();
const inflight = new Map<string, Promise<Narrative | null>>();

/** Consumo acumulado desde el arranque (se registra en consola para vigilar el coste). */
export const usage = { calls: 0, inputTokens: 0, outputTokens: 0, rejected: 0 };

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
  client ??= new Anthropic({ maxRetries: 1 });
  const m = model();
  const modern = /^claude-(opus|sonnet|haiku|fable)-5/.test(m);
  const fallback = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(m);
  try {
    const msg = await client.beta.messages.create(
      {
        model: m,
        max_tokens: 4000,
        system: SYSTEM,
        messages: [{ role: 'user', content: `${INSTRUCTIONS[kind]}\n\nHechos del motor del juego (JSON):\n${JSON.stringify(facts)}` }],
        output_config: { ...(modern ? { effort: 'low' as const } : {}), format: { type: 'json_schema', schema: SCHEMA } },
        ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      },
      { timeout: 45_000 },
    );
    usage.calls++;
    usage.inputTokens += msg.usage.input_tokens;
    usage.outputTokens += msg.usage.output_tokens;
    console.log(`[ia] ${kind}: ${msg.usage.input_tokens} in / ${msg.usage.output_tokens} out · ${usage.calls} llamadas, ${usage.inputTokens + usage.outputTokens} tokens desde el arranque`);
    if (msg.stop_reason !== 'end_turn') {
      console.warn(`[ia] ${kind}: stop_reason=${msg.stop_reason}`);
      return null;
    }
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const out = validateNarrative(JSON.parse(text), facts);
    if (!out) {
      usage.rejected++;
      console.warn(`[ia] ${kind}: salida descartada por validación (${usage.rejected} desde el arranque)`);
    }
    return out;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error('[ia] ANTHROPIC_API_KEY no válida: se usa la narrativa local.');
    else if (err instanceof Anthropic.RateLimitError) console.warn('[ia] límite de peticiones alcanzado: narrativa local.');
    else if (err instanceof Anthropic.APIError) console.warn(`[ia] error ${err.status}: ${err.message}`);
    else console.warn('[ia] fallo inesperado:', (err as Error).message);
    return null;
  }
}
