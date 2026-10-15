// Persistencia local (localStorage): partida en un sobre versionado, copia de seguridad,
// cuarentena de datos ilegibles y contador de revisión para detectar otras pestañas.
// Nada se borra sin una acción explícita del usuario.
import type { Career, Meta } from './types';
import { SCHEMA, migrate, validateCareer } from './migrations';

const KEY = 'mister:career';            // sobre { format, schema, rev, savedAt, career }
const LEGACY = 'mister:career:v1';      // formato antiguo (Career crudo). Nunca se escribe ni se borra; solo se lee
                                        // mientras el formato nuevo no se haya usado (ver activeRaw).
const REV = 'mister:career:rev';
export const REV_KEY = REV;
const BACKUP = 'mister:career:backup';
const QUARANTINE = 'mister:quarantine:career';
const META = 'mister:meta:v1';
const META_QUARANTINE = 'mister:quarantine:meta';
const FORMAT = 'mister-save';

export type LoadResult =
  | { status: 'empty' }
  | { status: 'ok'; career: Career; rev: number; migratedFrom?: number }
  | { status: 'corrupt'; reason: string }
  | { status: 'future'; schema: number };

export type WriteResult = { ok: true; rev: number } | { ok: false; reason: 'conflict' | 'quota' | 'unavailable' };

const get = (k: string): string | null => {
  try { return localStorage.getItem(k); } catch { return null; }
};
const set = (k: string, v: string): boolean => {
  try { localStorage.setItem(k, v); return true; } catch { return false; }
};

export function storageAvailable(): boolean {
  try {
    localStorage.setItem('mister:probe', '1');
    localStorage.removeItem('mister:probe');
    return true;
  } catch {
    return false;
  }
}

/** Interpreta un guardado (sobre nuevo o formato antiguo), lo migra y lo valida. Sin efectos secundarios. */
export function interpretSave(raw: string): Exclude<LoadResult, { status: 'empty' }> {
  let data: Record<string, unknown>;
  try { data = JSON.parse(raw); } catch { return { status: 'corrupt', reason: 'El archivo no es JSON válido' }; }
  if (!data || typeof data !== 'object') return { status: 'corrupt', reason: 'El guardado está vacío' };
  const envelope = data.format === FORMAT;
  const body = (envelope ? data.career : data) as Record<string, unknown> | undefined;
  const schema = envelope ? Number(data.schema) : Number(body?.version);
  if (!Number.isFinite(schema)) return { status: 'corrupt', reason: 'El guardado no indica su versión' };
  if (schema > SCHEMA) return { status: 'future', schema };
  let career: Career;
  try { career = migrate(body as Record<string, unknown>).career; } catch (e) { return { status: 'corrupt', reason: (e as Error).message }; }
  const problem = validateCareer(career);
  if (problem) return { status: 'corrupt', reason: problem };
  return { status: 'ok', career, rev: envelope ? Number(data.rev) || 0 : 0, migratedFrom: schema < SCHEMA ? schema : undefined };
}

export const readRev = () => Number(get(REV) ?? 0) || 0;

/**
 * Partida activa. El slot antiguo solo cuenta mientras no exista contador de revisión: en cuanto el juego
 * ha guardado o se ha abandonado una carrera con el formato nuevo, ese slot es historia y no debe reabrirse.
 */
const activeRaw = (): string | null => get(KEY) ?? (get(REV) === null ? get(LEGACY) : null);

export function loadCareer(): LoadResult {
  const raw = activeRaw();
  if (!raw) return { status: 'empty' };
  const res = interpretSave(raw);
  if (res.status === 'corrupt' || res.status === 'future') {
    // Copia intacta para poder descargarla o repararla; el original sigue en su sitio.
    set(QUARANTINE, JSON.stringify({ at: new Date().toISOString(), reason: res.status === 'corrupt' ? res.reason : `versión ${res.schema}`, raw }));
  }
  if (res.status === 'ok' && get(KEY)) return { ...res, rev: readRev() };
  return res;
}

/** Escribe solo si nadie (otra pestaña) ha guardado desde nuestra última lectura. */
export function writeCareer(c: Career, baseRev: number): WriteResult {
  if (!storageAvailable()) return { ok: false, reason: 'unavailable' };
  if (readRev() !== baseRev) return { ok: false, reason: 'conflict' };
  const rev = baseRev + 1;
  if (!set(KEY, JSON.stringify({ format: FORMAT, schema: SCHEMA, rev, savedAt: new Date().toISOString(), career: c }))) return { ok: false, reason: 'quota' };
  set(REV, String(rev));
  return { ok: true, rev };
}

/** Único borrado posible: al abandonar una carrera, después de copiarla a la copia de seguridad. */
export function clearCareer(): number {
  backupCareer();
  try { localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
  const rev = readRev() + 1;
  set(REV, String(rev));
  return rev;
}

export function backupCareer() {
  const raw = activeRaw();
  if (raw) set(BACKUP, raw);
}

export function restoreBackup(): Career | null {
  const raw = get(BACKUP);
  if (!raw) return null;
  const res = interpretSave(raw);
  return res.status === 'ok' ? res.career : null;
}

/** Texto descargable con la partida actual, o la copia en cuarentena si no se pudo cargar. */
export function exportableSave(): string | null {
  const q = get(QUARANTINE);
  const current = activeRaw();
  if (current) return current;
  if (q) { try { return (JSON.parse(q) as { raw: string }).raw; } catch { return q; } }
  return null;
}

export function downloadSave(text: string, name = 'mister-partida') {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const emptyMeta = (): Meta => ({ unlocked: {}, spent: 0, perks: [], careers: [] });

export function loadMeta(): Meta {
  const raw = get(META);
  if (!raw) return emptyMeta();
  try {
    const m = JSON.parse(raw) as Partial<Meta>;
    return { ...emptyMeta(), ...m };
  } catch {
    set(META_QUARANTINE, raw); // los logros no se pierden aunque el JSON esté roto
    return emptyMeta();
  }
}

export function saveMeta(m: Meta) {
  set(META, JSON.stringify(m));
}
