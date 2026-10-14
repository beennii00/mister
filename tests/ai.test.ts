import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { narrate, validateNarrative } from '../server/ai';
import { applyNarrative } from '../src/narrativeClient';
import { createCareer } from '../src/game/career';

const facts = { marcador: 'Real Montalbán CF 2-1 Atlético Brenia', club: 'Real Montalbán CF' };

describe('validación de la salida de la IA', () => {
  test('acepta texto coherente con los hechos', () => {
    const v = validateNarrative({ title: 'Montalbán remonta ante el Brenia', body: 'El 2-1 final premia la insistencia del equipo local en el Alcázar.', quote: '' }, facts);
    expect(v).toEqual({ title: 'Montalbán remonta ante el Brenia', body: 'El 2-1 final premia la insistencia del equipo local en el Alcázar.', quote: undefined });
  });
  test('rechaza marcadores inventados', () => {
    expect(validateNarrative({ title: 'Goleada del Montalbán', body: 'Un contundente 4-0 que nadie esperaba en el Alcázar esta noche.', quote: '' }, facts)).toBeNull();
  });
  test('rechaza estructuras inválidas o vacías', () => {
    expect(validateNarrative(null, facts)).toBeNull();
    expect(validateNarrative({ title: 'x', body: 'corto' }, facts)).toBeNull();
    expect(validateNarrative({ title: 42, body: 'texto suficientemente largo para pasar la validación.' }, facts)).toBeNull();
  });
});

describe('proveedor Claude (API simulada)', () => {
  let server: http.Server;
  let lastBody: Record<string, unknown> = {};
  let lastBeta = '';
  let reply: () => unknown = () => ({});

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (d) => (data += d));
      req.on('end', () => {
        lastBody = JSON.parse(data);
        lastBeta = String(req.headers['anthropic-beta'] ?? '');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply()));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ANTHROPIC_API_KEY = 'test-key';
  });
  afterAll(() => {
    server.close();
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_BASE_URL;
  });

  const message = (text: string, stop = 'end_turn') => ({
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
    content: [{ type: 'text', text }], stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  });

  test('envía hechos estructurados y devuelve texto validado', async () => {
    reply = () => message(JSON.stringify({ title: 'El Montalbán sufre pero gana', body: 'Un 2-1 trabajado que mantiene vivo el sueño del título en el Alcázar.', quote: 'Hemos competido.' }));
    const out = await narrate('cronica', facts);
    expect(out).toEqual({ title: 'El Montalbán sufre pero gana', body: 'Un 2-1 trabajado que mantiene vivo el sueño del título en el Alcázar.', quote: 'Hemos competido.' });
    expect(lastBody.model).toBe('claude-opus-5-5');
    expect(lastBody.fallbacks).toBe('default');
    expect(lastBeta).toContain('server-side-fallback-2026-07-01');
    expect((lastBody.output_config as { format: { type: string } }).format.type).toBe('json_schema');
    expect(JSON.stringify(lastBody.messages)).toContain('Atlético Brenia');
  });

  test('si la IA inventa datos o se niega, devuelve null (el juego usa el texto local)', async () => {
    reply = () => message(JSON.stringify({ title: 'Goleada histórica', body: 'Un 5-0 que pasará a la historia del club, sin discusión posible.', quote: '' }));
    expect(await narrate('cronica', { ...facts, extra: 1 })).toBeNull();
    reply = () => message('', 'refusal');
    expect(await narrate('noticia', { tema: 'x', n: 2 })).toBeNull();
    reply = () => message('esto no es JSON');
    expect(await narrate('noticia', { tema: 'y', n: 3 })).toBeNull();
  });

  test('el cliente sustituye el texto local solo cuando hay respuesta válida', () => {
    const c = createCareer({ manager: 'Test', clubId: 'montalban', difficulty: 'normal', seed: 1 });
    const req = c.narratives[0];
    const kept = applyNarrative(c, req, null);
    expect(kept.news[0].ai).toBe(false);
    expect(kept.narratives).toHaveLength(0);
    const patched = applyNarrative(c, req, { title: 'Nuevo titular de la IA', body: 'Cuerpo generado por la IA a partir de los hechos.' });
    expect(patched.news[0]).toMatchObject({ title: 'Nuevo titular de la IA', ai: true });
  });
});
