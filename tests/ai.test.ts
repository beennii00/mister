import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEFAULT_MODEL, contradiction, inventDilemma, narrate, scoreTimeline, validateNarrative } from '../server/ai';
import { incoherentResult } from '../src/game/dilemmas';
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
  test('validador canónico: rechaza cifras y nombres propios que el motor no ha dado', () => {
    const f = {
      ...facts, goles: [{ minuto: 94, jugador: 'Hugo Iturbe', equipo: 'Real Montalbán CF' }], posesion: 57,
      memoria: { promesasActivas: [{ compromiso: 'Pablo Urquiza será titular en al menos 2 de los próximos 3 partidos', protagonista: 'Pablo Urquiza', progreso: 'titular 1/2', quedanJornadas: 1 }] },
    };
    // Coherente: nombres y cifras del JSON, minuto de añadido incluido
    expect(contradiction('Hugo Iturbe marcó en el 90+4 y el Real Montalbán CF tuvo el 57% del balón. Pablo Urquiza sigue esperando su segunda titularidad.', f)).toBeNull();
    // Cifras inventadas
    expect(contradiction('El Montalbán remató 23 veces.', f)).toMatch(/cifra/);
    expect(contradiction('Hugo Iturbe marcó en el 90+7.', f)).toMatch(/cifra/);
    // Nombres inventados (dos palabras con mayúscula que no están en los hechos)
    expect(contradiction('Tras el partido, Pedro Gómez pidió calma.', f)).toMatch(/nombre/);
    // Inicio de frase con mayúscula no cuenta como nombre
    expect(contradiction('Después Hugo Iturbe celebró con la grada.', f)).toBeNull();
    // Y la salida entera se descarta si lo contradice
    expect(validateNarrative({ title: 'Pedro Gómez salva al Montalbán', body: 'Un 2-1 trabajado que mantiene vivo el sueño del título en el Alcázar.', quote: '' }, f)).toBeNull();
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

  test('envía hechos estructurados y devuelve texto validado (modelo económico por defecto)', async () => {
    reply = () => message(JSON.stringify({ title: 'El Montalbán sufre pero gana', body: 'Un 2-1 trabajado que mantiene vivo el sueño del título en el Alcázar.', quote: 'Hemos competido.' }));
    const out = await narrate('cronica', facts);
    expect(out).toEqual({ title: 'El Montalbán sufre pero gana', body: 'Un 2-1 trabajado que mantiene vivo el sueño del título en el Alcázar.', quote: 'Hemos competido.' });
    expect(DEFAULT_MODEL).toBe('claude-haiku-5-5');
    expect(lastBody.model).toBe('claude-haiku-5-5');
    expect(lastBody.fallbacks).toBeUndefined(); // Haiku 5.5 no admite fallbacks de servidor
    expect((lastBody.output_config as { effort?: string; format: { type: string } }).effort).toBe('low');
    expect((lastBody.output_config as { format: { type: string } }).format.type).toBe('json_schema');
    expect(JSON.stringify(lastBody.messages)).toContain('Atlético Brenia');
  });

  test('con AI_MODEL=claude-opus-5-5 se mantiene el fallback de servidor', async () => {
    process.env.AI_MODEL = 'claude-opus-5-5';
    try {
      reply = () => message(JSON.stringify({ title: 'El Montalbán sufre pero gana', body: 'Un 2-1 trabajado que mantiene vivo el sueño del título en el Alcázar.', quote: '' }));
      await narrate('cronica', { ...facts, variante: 'opus' });
      expect(lastBody.model).toBe('claude-opus-5-5');
      expect(lastBody.fallbacks).toBe('default');
      expect(lastBeta).toContain('server-side-fallback-2026-07-01');
    } finally {
      delete process.env.AI_MODEL;
    }
  });

  test('si la IA inventa datos o se niega, devuelve null (el juego usa el texto local)', async () => {
    reply = () => message(JSON.stringify({ title: 'Goleada histórica', body: 'Un 5-0 que pasará a la historia del club, sin discusión posible.', quote: '' }));
    expect(await narrate('cronica', { ...facts, extra: 1 })).toBeNull();
    reply = () => message('', 'refusal');
    expect(await narrate('noticia', { tema: 'x', n: 2 })).toBeNull();
    reply = () => message('esto no es JSON');
    expect(await narrate('noticia', { tema: 'y', n: 3 })).toBeNull();
  });

  test('eventos: la IA reescribe también las opciones si cuadran con las del juego', async () => {
    const ev = {
      tipo: 'filtracion', titular: 'Un topo en el vestuario', situacion: 'La charla del último partido sale publicada palabra por palabra.', club: 'Real Montalbán CF',
      opciones: [{ nombre: 'Buscar al topo', detalle: 'Cero confianza hasta que aparezca.', efectos: ['Vestuario −4', 'Junta +3'] }, { nombre: 'Cerrar filas', detalle: 'El grupo es lo primero.', efectos: ['Vestuario +3'] }],
    };
    const text = { title: 'Alguien habla más de la cuenta en el vestuario', body: 'La charla del último partido ha salido publicada y en el vestuario todos sospechan de todos. El míster tiene que mover ficha.', quote: '' };
    reply = () => message(JSON.stringify({ ...text, opciones: [{ label: 'Perseguir la filtración', desc: 'Mano dura hasta dar con el responsable.' }, { label: 'Proteger al grupo', desc: 'Nada de cazas de brujas: el grupo primero.' }] }));
    const out = await narrate('evento', ev);
    expect(out?.options?.map((o) => o.label)).toEqual(['Perseguir la filtración', 'Proteger al grupo']);
    expect((lastBody.output_config as { format: { schema: { properties: Record<string, unknown> } } }).format.schema.properties.opciones).toBeDefined();
    // Si faltan opciones, se conservan las del juego pero el titular y el cuerpo valen
    reply = () => message(JSON.stringify({ ...text, opciones: [{ label: 'Perseguir la filtración', desc: 'Mano dura hasta dar con el responsable.' }] }));
    const partial = await narrate('evento', { ...ev, n: 2 });
    expect(partial?.title).toBe(text.title);
    expect(partial?.options).toBeUndefined();
  });

  test('dilemas: acepta uno equilibrado del catálogo y descarta nombres inventados o efectos fuera de catálogo', async () => {
    const f = { club: 'Real Montalbán CF', jugadores: [{ nombre: 'Hugo Iturbe', puesto: 'DC' }], recientes: ['El Montalbán gana en el Alcázar'] };
    const good = {
      tema: 'vestuario', protagonista: 'jugador', jugador: 'Hugo Iturbe', title: 'Hugo Iturbe quiere tirar los penaltis',
      body: 'Hugo Iturbe ha pedido ser el lanzador de penaltis y el vestuario está dividido. Espera una respuesta antes del próximo partido.',
      opciones: [
        { label: 'Darle los penaltis', desc: 'Confías en su golpeo y lo anuncias en el vestuario.', result: 'Iturbe sonríe; el anterior lanzador, no tanto.', headline: 'Iturbe será el nuevo lanzador', a_favor: ['jugador_mas'], en_contra: ['vestuario_menos'] },
        { label: 'Mantener al lanzador', desc: 'Las jerarquías del vestuario se respetan.', result: 'El grupo lo agradece, pero Iturbe se queda con la espina.', headline: 'El míster no cambia de lanzador', a_favor: ['vestuario_mas'], en_contra: ['jugador_menos'] },
      ],
    };
    reply = () => message(JSON.stringify(good));
    expect(await inventDilemma(f)).toMatchObject({ topic: 'vestuario', role: 'jugador', player: 'Hugo Iturbe' });
    expect(JSON.stringify(lastBody.output_config)).toContain('jugador_menos');
    reply = () => message(JSON.stringify({ ...good, body: 'Pedro Gómez, el representante, presiona para que Hugo Iturbe tire los penaltis del equipo esta temporada.' }));
    expect(await inventDilemma(f)).toBeNull();
    reply = () => message(JSON.stringify({ ...good, opciones: [good.opciones[0], { ...good.opciones[1], en_contra: ['ganar_liga'] }] }));
    expect(await inventDilemma(f)).toBeNull();
    reply = () => message(JSON.stringify({ ...good, opciones: [good.opciones[0], { ...good.opciones[1], en_contra: [] }] })); // sin precio
    expect(await inventDilemma(f)).toBeNull();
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

describe('regresiones del validador (rechazos observados con la API real)', () => {
  const facts = {
    marcador: 'SD Castrillo 2-1 CD Alameda del Río', homeTeam: 'SD Castrillo', awayTeam: 'CD Alameda del Río',
    goles: [{ minuto: 20, jugador: 'Nacho Varela', equipo: 'SD Castrillo' }, { minuto: 55, jugador: 'Andrés Cuero', equipo: 'CD Alameda del Río' }, { minuto: 88, jugador: 'Nacho Varela', equipo: 'SD Castrillo' }],
  };
  test('acepta marcadores intermedios reales y sigue rechazando los inventados', () => {
    expect(scoreTimeline(facts)).toEqual(expect.arrayContaining(['1-0', '1-1', '2-1']));
    expect(validateNarrative({ title: 'Varela decide en el 88', body: 'Del 1-0 al 1-1 y, al final, un 2-1 que vale oro para el SD Castrillo ante el CD Alameda del Río.', quote: '' }, facts)).not.toBeNull();
    expect(validateNarrative({ title: 'Varela decide en el 88', body: 'El SD Castrillo llegó a ir 2-0 antes del 2-1 final ante el CD Alameda del Río.', quote: '' }, facts)).toBeNull();
  });
  test('un salto de línea entre titular y cuerpo no fabrica un nombre propio («Castrillo Un»)', () => {
    expect(contradiction('Noche grande en SD Castrillo\nUn aficionado lloraba en la grada.', facts)).toBeNull();
    expect(contradiction('Gol de Nacho Varela\nLe abrazó todo el banquillo.', facts)).toBeNull();
    expect(contradiction('Noche grande\nPedro Gómez lo celebró.', facts)).toMatch(/nombre/);
  });
  test('el resultado de un dilema no puede anunciar consecuencias que no aplica', () => {
    expect(incoherentResult('La junta toma nota y el presidente se queja en privado.', ['aficion_mas', 'vestuario_menos'])).toMatch(/junta/);
    expect(incoherentResult('La junta toma nota y el presidente sonríe.', ['junta_mas', 'vestuario_menos'])).toBeNull();
    expect(incoherentResult('Iturbe sonríe; el anterior lanzador, no tanto.', ['jugador_mas', 'vestuario_menos'])).toBeNull();
  });
});
