// Preferencias de este navegador (no van en la partida): velocidad del partido y animaciones.
// El tamaño del texto se deja al zoom del navegador, que sí recalcula el diseño adaptable.
// Si el almacenamiento falla, se usan los valores por defecto.
export interface Prefs {
  speed: 1 | 3 | 8;
  motion: 'sistema' | 'reducido';
  match: 'sim' | 'pizarra';      // cómo se juega el partido por defecto
  boardClock: 'reloj' | 'libre';  // la pizarra de las ocasiones, con o sin reloj (accesibilidad)
}

const KEY = 'mister:prefs';
export const DEFAULT_PREFS: Prefs = { speed: 1, motion: 'sistema', match: 'sim', boardClock: 'reloj' };

export function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return {
      speed: raw.speed === 3 || raw.speed === 8 ? raw.speed : 1,
      motion: raw.motion === 'reducido' ? 'reducido' : 'sistema',
      match: raw.match === 'pizarra' ? 'pizarra' : 'sim',
      boardClock: raw.boardClock === 'libre' ? 'libre' : 'reloj',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/** Guarda y aplica: las animaciones se leen desde CSS con un atributo en <html>. */
export function savePrefs(p: Prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* sin almacenamiento: vale para esta sesión */ }
  applyPrefs(p);
}

export function applyPrefs(p: Prefs = loadPrefs()) {
  const root = document.documentElement;
  root.dataset.motion = p.motion;
}

/** Movimiento reducido: el del sistema o el elegido en los ajustes. */
export const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reducido' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
