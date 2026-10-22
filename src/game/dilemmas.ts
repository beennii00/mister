// Dilemas inventados por la IA. La IA plantea la situación y sus opciones, pero cada opción solo puede usar
// efectos de este catálogo cerrado, con magnitudes fijas y equilibradas: la IA escribe, el juego decide cuánto pesa.
// Sin dependencias del motor: lo comparten el juego (que los aplica) y el servidor (que los valida).

export const EFFECTS = {
  vestuario_mas: { tone: 'pos', hint: 'mejora el ánimo de todo el vestuario' },
  vestuario_menos: { tone: 'neg', hint: 'empeora el ánimo de todo el vestuario' },
  aficion_mas: { tone: 'pos', hint: 'la afición se pone de tu lado' },
  aficion_menos: { tone: 'neg', hint: 'la afición se enfada' },
  junta_mas: { tone: 'pos', hint: 'sube la confianza de la junta directiva' },
  junta_menos: { tone: 'neg', hint: 'baja la confianza de la junta directiva' },
  caja_mas: { tone: 'pos', hint: 'entra algo de dinero en la caja (la cifra la pone el juego)' },
  caja_menos: { tone: 'neg', hint: 'sale algo de dinero de la caja (la cifra la pone el juego)' },
  forma_mas: { tone: 'pos', hint: 'los titulares llegan en mejor forma al próximo partido' },
  forma_menos: { tone: 'neg', hint: 'los titulares llegan en peor forma al próximo partido' },
  fisico_mas: { tone: 'pos', hint: 'los titulares recuperan físico' },
  fisico_menos: { tone: 'neg', hint: 'los titulares pierden físico' },
  palabra_mas: { tone: 'pos', hint: 'gana credibilidad la palabra del entrenador' },
  palabra_menos: { tone: 'neg', hint: 'pierde credibilidad la palabra del entrenador' },
  jugador_mas: { tone: 'pos', hint: 'mejora mucho la moral del jugador protagonista (exige "jugador")' },
  jugador_menos: { tone: 'neg', hint: 'empeora mucho la moral del jugador protagonista (exige "jugador")' },
} as const satisfies Record<string, { tone: 'pos' | 'neg'; hint: string }>;
export type EffectKey = keyof typeof EFFECTS;
export const EFFECT_KEYS = Object.keys(EFFECTS) as EffectKey[];

/** De qué va el dilema (sección de la Gaceta) y quién lo plantea (retrato de la escena). */
export const DILEMMA_TOPICS = ['vestuario', 'junta', 'prensa', 'finanzas', 'cantera'] as const;
export const DILEMMA_ROLES = ['presidente', 'director', 'periodista', 'aficionado', 'patrocinador', 'medico', 'jugador'] as const;
export type DilemmaTopic = (typeof DILEMMA_TOPICS)[number];
export type DilemmaRole = (typeof DILEMMA_ROLES)[number];

export interface DilemmaChoice { label: string; desc: string; result: string; headline: string; effects: EffectKey[] }
export interface Dilemma { topic: DilemmaTopic; role: DilemmaRole; player?: string; title: string; body: string; choices: DilemmaChoice[] }

const base = (k: EffectKey) => k.replace(/_(mas|menos)$/, '');

/** Palabras que delatan de qué consecuencia habla un texto. Solo las inequívocas: mejor dejar pasar que rechazar de más. */
const DOMAIN_WORDS: Record<string, RegExp> = {
  junta: /(^|[^\p{L}])(junta|palco|presidente|consejo|directiva)([^\p{L}]|$)/iu,
  aficion: /(^|[^\p{L}])(afici[oó]n|grada|hinchas|peñas?|seguidores)([^\p{L}]|$)/iu,
  vestuario: /(^|[^\p{L}])(vestuario|plantilla)([^\p{L}]|$)/iu,
  caja: /(^|[^\p{L}])(caja|dinero|euros|ingresos?|presupuesto|cuentas)([^\p{L}]|$)/iu,
  fisico: /(^|[^\p{L}])(f[ií]sico|fatiga|cansancio)([^\p{L}]|$)/iu,
};
/** El texto de lo que pasa tras decidir no puede anunciar consecuencias que la opción no tiene (la auditoría vio «la junta se queja» sin efecto de junta). */
export function incoherentResult(result: string, effects: EffectKey[]): string | null {
  const bases = new Set(effects.map(base));
  for (const [domain, re] of Object.entries(DOMAIN_WORDS)) if (re.test(result) && !bases.has(domain)) return `el resultado habla de ${domain} y la opción no lo cambia`;
  return null;
}
const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/[*#`_]/g, '').replace(/\s+/g, ' ').trim() : '');
const within = (s: string, lo: number, hi: number) => s.length >= lo && s.length <= hi;

/**
 * Comprueba la forma y el equilibrio de un dilema: 2-3 opciones distintas, cada una con 2-3 efectos del catálogo,
 * al menos uno a favor y otro en contra, sin anularse entre sí, y los del jugador solo con un jugador de la plantilla.
 * Devuelve el dilema limpio o el motivo del rechazo.
 */
export function validateDilemma(raw: unknown, squadNames: string[]): Dilemma | string {
  if (!raw || typeof raw !== 'object') return 'no es un objeto';
  const r = raw as Record<string, unknown>;
  const title = clean(r.title), body = clean(r.body);
  if (!within(title, 8, 90)) return 'titular de longitud no válida';
  if (!within(body, 40, 600)) return 'situación de longitud no válida';
  if (!DILEMMA_TOPICS.includes(r.topic as DilemmaTopic)) return 'tema no válido';
  if (!DILEMMA_ROLES.includes(r.role as DilemmaRole)) return 'protagonista no válido';
  const player = clean(r.player) || undefined;
  if (player && !squadNames.includes(player)) return `jugador fuera de la plantilla: ${player}`;
  if (r.role === 'jugador' && !player) return 'el protagonista es un jugador sin nombre';
  if (!Array.isArray(r.choices) || r.choices.length < 2 || r.choices.length > 3) return 'hacen falta 2 o 3 opciones';
  const choices: DilemmaChoice[] = [];
  for (const c of r.choices as Record<string, unknown>[]) {
    const label = clean(c?.label), desc = clean(c?.desc), result = clean(c?.result), headline = clean(c?.headline);
    if (!within(label, 3, 60) || !within(desc, 10, 170) || !within(result, 10, 240) || !within(headline, 8, 90)) return 'texto de opción de longitud no válida';
    if (headline.toLowerCase() === title.toLowerCase()) return 'el titular repite el título';
    const effects = Array.isArray(c?.effects) ? (c.effects as unknown[]) : [];
    if (effects.length < 2 || effects.length > 3 || new Set(effects).size !== effects.length) return 'cada opción lleva 2 o 3 efectos distintos';
    if (!effects.every((e): e is EffectKey => EFFECT_KEYS.includes(e as EffectKey))) return 'efecto fuera del catálogo';
    const tones = effects.map((e) => EFFECTS[e].tone);
    if (!tones.includes('pos') || !tones.includes('neg')) return 'cada opción necesita un efecto a favor y otro en contra';
    if (new Set(effects.map(base)).size !== effects.length) return 'una opción sube y baja lo mismo';
    if (!player && effects.some((e) => e.startsWith('jugador_'))) return 'efecto de jugador sin jugador';
    const incoherent = incoherentResult(result, effects as EffectKey[]);
    if (incoherent) return incoherent;
    choices.push({ label, desc, result, headline, effects: effects as EffectKey[] });
  }
  if (new Set(choices.map((c) => [...c.effects].sort().join())).size !== choices.length) return 'dos opciones con los mismos efectos';
  if (new Set(choices.map((c) => c.label.toLowerCase())).size !== choices.length) return 'dos opciones con el mismo nombre';
  return { topic: r.topic as DilemmaTopic, role: r.role as DilemmaRole, player, title, body, choices };
}
