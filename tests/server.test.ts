import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app';
import { UsageLimiter } from '../server/limits';

describe('limitador de uso', () => {
  test('ventana deslizante por IP con reloj controlado', () => {
    let now = 0;
    const l = new UsageLimiter({ ipPerHour: 2, careerPerDay: 10, ipModelPerDay: 100, globalPerDay: 10 }, () => now);
    expect(l.hitIp('a')).toBeNull();
    expect(l.hitIp('a')).toBeNull();
    const d = l.hitIp('a');
    expect(d).toMatchObject({ scope: 'ip' });
    expect(d!.retryAfter).toBe(3600);
    expect(l.hitIp('b')).toBeNull(); // otra IP no comparte cupo
    now = 3_600_001;
    expect(l.hitIp('a')).toBeNull();
  });

  test('cambiar de id de partida no esquiva el cupo diario por IP', () => {
    const l = new UsageLimiter({ ipPerHour: 100, careerPerDay: 50, ipModelPerDay: 3, globalPerDay: 100 }, () => 0);
    for (let i = 0; i < 3; i++) expect(l.takeModelCall(`falsa-${i}`, '1.2.3.4').ok).toBe(true);
    expect(l.takeModelCall('otra-mas', '1.2.3.4')).toMatchObject({ ok: false, scope: 'ip-dia' });
    expect(l.takeModelCall('otra-mas', '5.6.7.8').ok).toBe(true);  // otra IP tiene su propio cupo
  });

  test('presupuesto por partida y techo global', () => {
    let now = 0;
    const l = new UsageLimiter({ ipPerHour: 100, careerPerDay: 2, ipModelPerDay: 100, globalPerDay: 3 }, () => now);
    expect(l.takeModelCall('c1').ok).toBe(true);
    expect(l.takeModelCall('c1').ok).toBe(true);
    expect(l.takeModelCall('c1')).toMatchObject({ ok: false, scope: 'career' });
    expect(l.takeModelCall('c2').ok).toBe(true);
    expect(l.takeModelCall('c3')).toMatchObject({ ok: false, scope: 'global' });
    now = 24 * 3_600_000 + 1;
    expect(l.takeModelCall('c3').ok).toBe(true);
  });
});

describe('endpoint /api/narrative', () => {
  let upstream: http.Server;
  let api: http.Server;
  let base = '';
  let modelCalls = 0;

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        modelCalls++;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
          content: [{ type: 'text', text: JSON.stringify({ title: 'Titular de prueba válido', body: 'Cuerpo de la noticia con longitud suficiente para validar.', quote: '' }) }],
          usage: { input_tokens: 10, output_tokens: 10 },
        }));
      });
    });
    await new Promise<void>((r) => upstream.listen(0, r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const app = createApp(new UsageLimiter({ ipPerHour: 6, careerPerDay: 2, ipModelPerDay: 100, globalPerDay: 50 }));
    api = app.listen(0);
    await new Promise((r) => api.once('listening', r));
    base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    upstream.close();
    api.close();
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_BASE_URL;
  });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/narrative`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  test('rechaza peticiones mal formadas o de otro origen', async () => {
    expect((await post({ kind: 'hackeo', facts: {} })).status).toBe(400);
    expect((await post({ kind: 'noticia', facts: { tema: 'x'.repeat(2000) } })).status).toBe(400);
    expect((await post({ kind: 'noticia', facts: { tema: 'x' } }, { origin: 'https://otra-web.example' })).status).toBe(403);
  });

  test('presupuesto por partida: la caché no consume, una petición nueva sí', async () => {
    const before = modelCalls;
    const a = await post({ kind: 'noticia', facts: { tema: 'uno' }, careerId: 'carrera-1' });
    expect(await a.json()).toMatchObject({ ok: true });
    const again = await post({ kind: 'noticia', facts: { tema: 'uno' }, careerId: 'carrera-1' });
    expect(again.status).toBe(200); // acierto de caché
    await post({ kind: 'noticia', facts: { tema: 'dos' }, careerId: 'carrera-1' });
    const third = await post({ kind: 'noticia', facts: { tema: 'tres' }, careerId: 'carrera-1' });
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await third.json()).toMatchObject({ scope: 'career' });
    expect(modelCalls - before).toBe(2);
  });

  test('dilemas: mismos filtros de origen y forma; una salida inservible se queda en ok:false', async () => {
    const dil = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${base}/api/dilemma`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    expect((await dil({})).status).toBe(400);
    expect((await dil({ facts: { club: 'x' } }, { origin: 'https://otra-web.example' })).status).toBe(403);
    const r = await dil({ facts: { club: 'Real Montalbán CF', jugadores: [] }, careerId: 'dilema-1' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: false }); // la API simulada no devuelve un dilema
  });

  test('límite por IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await post({ kind: 'noticia', facts: { tema: `ip-${i}` }, careerId: `c-${i}` })).status);
    expect(statuses).toContain(429);
  });
});
