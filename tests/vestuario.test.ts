import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { forceEvent, resolveEvent } from '../src/game/events';
import { MAX_TALKS, answerChat, awaitingReply, replyOptions, talkBlocker, talkTo, talksLeft } from '../src/game/vestuario';
import { bondOf } from '../src/game/common';
import { stanceOf } from '../src/game/promises';
import { renewalTerms } from '../src/game/transfers';
import { abs } from '../src/game/eventkit';
import { userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import { applyNarrative } from '../src/narrativeClient';
import { checkMessage } from '../server/ai';
import type { Career, Player } from '../src/game/types';

const fresh = (clubId = 'puertoclaro', seed = 7) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });
const step = (c: Career) => playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
function play(c: Career, n: number): Career {
  const target = c.md + n;
  while (c.md < target && c.phase === 'season') c = step(c);
  return c;
}
const find = (c: Career, id: string) => userClub(c).squad.find((p) => p.id === id)!;

/** Un titular indiscutible al que se deja en el banquillo jornada tras jornada (sin tocar a nadie más). */
function benchStar(c: Career): { c: Career; p: Player } {
  const sq = userClub(c).squad;
  const p = sq.filter((x) => c.lineup.includes(x.id) && x.pos !== 'POR' && !x.out).sort((a, b) => b.ovr - a.ovr)[0];
  return { c, p };
}
/** Banquillo jornada tras jornada hasta que pide explicaciones (otros mensajes suyos se contestan por el camino). */
function untilBenchMessage(): { c: Career; p: Player } {
  let { c, p } = benchStar(fresh());
  for (let i = 0; i < 10 && c.chats?.[p.id]?.prompt?.topic !== 'banquillo'; i++) {
    const pr = c.chats?.[p.id]?.prompt;
    if (pr) c = answerChat(c, p.id, replyOptions(c, p.id).find((o) => !o.disabled)!.id).career;
    c = step(keepOut(c, p.id));
  }
  return { c, p };
}
function keepOut(c: Career, id: string): Career {
  if (!c.lineup.includes(id)) return c;
  const sq = userClub(c).squad;
  const me = sq.find((x) => x.id === id)!;
  const sub = sq.find((x) => !c.lineup.includes(x.id) && !x.out && x.pos !== 'POR' && x.id !== id && x.pos === me.pos)
    ?? sq.find((x) => !c.lineup.includes(x.id) && !x.out && x.pos !== 'POR' && x.id !== id)!;
  return { ...c, lineup: c.lineup.map((x) => (x === id ? sub.id : x)) };
}

describe('el vestuario escribe', () => {
  test('quien se queda en el banquillo pide explicaciones; prometerle minutos crea la promesa y mejora el vínculo', () => {
    let { c, p } = untilBenchMessage();
    const t = c.chats?.[p.id];
    expect(t?.prompt?.topic, 'debería haber escrito tras 3 partidos en el banquillo').toBe('banquillo');
    expect(t!.unread).toBe(true);
    expect(t!.msgs.at(-1)!.from).toBe('jugador');
    // La IA puede darle voz: hay una petición de narrativa ligada al mensaje
    expect(c.narratives.some((n) => n.kind === 'mensaje' && n.targetId === t!.msgs.at(-1)!.id)).toBe(true);
    const bond = bondOf(find(c, p.id));
    const r = answerChat(c, p.id, 'prometer');
    expect(r.ok).toBe(true);
    expect(r.career.promises.some((x) => x.status === 'pending' && x.kind === 'playing_time' && x.targetId === p.id)).toBe(true);
    expect(bondOf(find(r.career, p.id))).toBeGreaterThan(bond);
    const after = r.career.chats![p.id];
    expect(after.prompt).toBeUndefined();
    expect(after.msgs.slice(-2).map((m) => m.from)).toEqual(['mister', 'jugador']);
    // No se puede contestar dos veces
    expect(answerChat(r.career, p.id, 'explicar').ok).toBe(false);
  });

  test('las respuestas se valoran al contestar: sin credibilidad, prometer queda bloqueado', () => {
    const { c, p } = untilBenchMessage();
    expect(replyOptions(c, p.id).find((o) => o.id === 'prometer')?.disabled).toBeUndefined();
    const liar = { ...c, credibility: 10 };
    expect(replyOptions(liar, p.id).find((o) => o.id === 'prometer')?.disabled).toBeTruthy();
    expect(answerChat(liar, p.id, 'prometer').ok).toBe(false);
  });

  test('romper la promesa hecha por mensaje hunde el vínculo', () => {
    let { c, p } = untilBenchMessage();
    c = answerChat(c, p.id, 'prometer').career;
    const bond = bondOf(find(c, p.id));
    for (let i = 0; i < 3; i++) c = step(keepOut(c, p.id));
    expect(c.promises.find((x) => x.targetId === p.id)?.status).toBe('broken');
    expect(bondOf(find(c, p.id))).toBeLessThanOrEqual(bond - 15);
  });

  test('no contestar a tiempo cuenta como un desplante', () => {
    const c = play(fresh(), 3);
    const p = userClub(c).squad[3];
    const now = abs(c);
    c.chats = { [p.id]: { msgs: [], prompt: { topic: 'moral', at: now - 1, expires: now } } };
    const bond = bondOf(p), morale = p.morale;
    const next = step(c);
    const q = find(next, p.id);
    expect(next.chats![p.id].prompt).toBeUndefined();
    expect(next.chats![p.id].msgs.at(-1)).toMatchObject({ from: 'nota' });
    expect(bondOf(q)).toBeLessThan(bond);
    expect(q.morale).toBeLessThanOrEqual(morale + 3); // −3 del desplante (el partido puede sumar algo)
  });

  test('una temporada sin contestar nada: como mucho un mensaje nuevo por jornada y tres abiertos a la vez', () => {
    let c = fresh('montalban', 3);
    let prevMsgs = 0;
    while (c.phase === 'season') {
      c = step(c);
      const open = awaitingReply(c);
      expect(open).toBeLessThanOrEqual(3);
      const incoming = Object.values(c.chats ?? {}).reduce((n, t) => n + t.msgs.filter((m) => m.from === 'jugador').length, 0);
      expect(incoming - prevMsgs).toBeLessThanOrEqual(1);
      prevMsgs = incoming;
      for (const t of Object.values(c.chats ?? {})) expect(t.msgs.length).toBeLessThanOrEqual(12);
    }
    expect(prevMsgs).toBeGreaterThan(0);
  });
});

describe('charlas del míster', () => {
  test(`como mucho ${MAX_TALKS} por jornada y una por jugador`, () => {
    const c0 = play(fresh(), 2);
    const [a, b, d] = userClub(c0).squad.filter((p) => !c0.chats?.[p.id]?.prompt);
    let c = talkTo(c0, a.id, 'interesarse').career;
    expect(talkBlocker(c, a.id)).toMatch(/esta jornada/);
    c = talkTo(c, b.id, 'interesarse').career;
    expect(talksLeft(c)).toBe(0);
    const r = talkTo(c, d.id, 'interesarse');
    expect(r.ok).toBe(false);
    // En la jornada siguiente vuelven a estar disponibles
    expect(talksLeft(play(c, 1))).toBe(MAX_TALKS);
  });

  test('el elogio llega si rinde; exigir pica a los competitivos y hunde a los temperamentales', () => {
    const c = play(fresh(), 2);
    const [a, b, d] = userClub(c).squad.filter((p) => !c.chats?.[p.id]?.prompt);
    a.form = 7.5; b.form = 5; b.bond = 50; d.personality = 'temperamental'; a.bond = 50;
    const praised = talkTo(c, a.id, 'elogiar').career;
    expect(bondOf(find(praised, a.id))).toBeGreaterThan(50);
    const empty = talkTo(c, b.id, 'elogiar').career;
    expect(bondOf(find(empty, b.id))).toBeLessThan(50);
    const hot = talkTo(c, d.id, 'exigir').career;
    expect(bondOf(find(hot, d.id))).toBeLessThan(bondOf(d));
    d.personality = 'profesional';
    const pro = talkTo(c, d.id, 'exigir').career;
    expect(find(pro, d.id).form).toBeGreaterThan(d.form);
  });
});

describe('el vínculo pesa', () => {
  test('las decisiones de despacho que castigan a un jugador concreto le dejan huella', () => {
    const c = play(fresh(), 3);
    c.results.push({ ...c.results.at(-1)!, home: c.clubId, hg: 0, ag: 1 }); // última derrota: puede salir la fiesta nocturna
    const ev = forceEvent(c, 'fiesta_nocturna', makeRng(1))!;
    const p = find(c, ev.playerId!);
    const r = resolveEvent(c, ev.id, 'apartar').career;
    expect(bondOf(find(r, p.id))).toBeLessThan(bondOf(p));
    // El resto del vestuario no cambia su vínculo por algo que no va con ellos
    const other = userClub(c).squad.find((x) => x.id !== p.id)!;
    expect(bondOf(find(r, other.id))).toBe(bondOf(other));
  });

  test('sin promesas de por medio, el vínculo decide si recela o confía al renovar', () => {
    const c = play(fresh(), 2);
    const p = userClub(c).squad[4];
    p.bond = 20;
    expect(stanceOf(c, p.id)).toBe('recela');
    const low = renewalTerms(p, stanceOf(c, p.id)).wage;
    p.bond = 80;
    expect(stanceOf(c, p.id)).toBe('confia');
    expect(renewalTerms(p, stanceOf(c, p.id)).wage).toBeLessThan(low);
    p.bond = 50;
    expect(stanceOf(c, p.id)).toBeNull();
  });
});

describe('la IA solo da voz', () => {
  test('el texto reescrito sustituye al mensaje; si inventa nombres o cifras, se descarta', () => {
    let { c, p } = untilBenchMessage();
    const req = c.narratives.find((n) => n.kind === 'mensaje')!;
    const facts = req.facts;
    expect(typeof checkMessage({ texto: 'Míster, llevo tiempo sin jugar y necesito entender qué espera de mí.' }, facts)).not.toBe('string');
    expect(checkMessage({ texto: 'Míster, Carlos Pérez me dijo que llevo 7 partidos fuera.' }, facts)).toMatch(/no respaldad/);
    const out = applyNarrative(c, req, { title: '', body: 'Míster, necesito entender qué espera de mí.' });
    const msg = Object.values(out.chats!).flatMap((t) => t.msgs).find((m) => m.id === req.targetId)!;
    expect(msg).toMatchObject({ text: 'Míster, necesito entender qué espera de mí.', ai: true });
    // La respuesta del míster sigue disponible: la IA no toca las opciones
    expect(replyOptions(out, p.id)).toHaveLength(3);
  });
});
