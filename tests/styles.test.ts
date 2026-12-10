import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Una llave sin cerrar no rompe la compilación: deja todo lo que viene después dentro de un bloque @media
// (le pasó al Vestuario, que solo se veía bien en móvil). Esta comprobación barata lo detecta.
describe('hoja de estilos', () => {
  test('todas las llaves cierran y ningún bloque @media se queda abierto', () => {
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    let depth = 0;
    css.split('\n').forEach((line, i) => {
      for (const ch of line) {
        if (ch === '{') depth++;
        if (ch === '}') depth--;
        expect(depth, `llave de cierre de más en la línea ${i + 1}`).toBeGreaterThanOrEqual(0);
      }
      // Un selector de primer nivel nunca empieza dentro de otro bloque salvo en @media/@supports/@keyframes
      if (/^\S[^{]*\{/.test(line) && !/^@/.test(line)) expect(depth - (line.split('{').length - 1) + (line.split('}').length - 1), `«${line.slice(0, 40)}» (línea ${i + 1}) está dentro de otro bloque`).toBe(0);
    });
    expect(depth).toBe(0);
  });
});
