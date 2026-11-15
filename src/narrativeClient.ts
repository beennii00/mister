// Cliente de narrativa: envía al servidor los hechos que el motor dejó en cola
// y sustituye el texto local por el de la IA cuando llega una respuesta válida.
// Si el servidor limita el uso (429) o falla, se conserva el texto local y se deja de insistir un rato.
import { useEffect, useRef, useState } from 'react';
import type { Career, NarrativeRequest } from './game/types';
import { dilemmaFacts, queueDilemma } from './game/events';

interface AiText { title: string; body: string; quote?: string; options?: { label: string; desc: string }[] }

let pausedUntil = 0;

export function useAiStatus(): { ai: boolean; model: string | null } | null {
  const [status, setStatus] = useState<{ ai: boolean; model: string | null } | null>(null);
  useEffect(() => {
    fetch('/api/status')
      .then((r) => (r.ok ? r.json() : { ai: false, model: null }))
      .catch(() => ({ ai: false, model: null }))
      .then(setStatus);
  }, []);
  return status;
}

export function applyNarrative(c: Career, req: NarrativeRequest, text: AiText | null): Career {
  const next: Career = { ...c, narratives: c.narratives.filter((n) => n.id !== req.id) };
  if (!text) return next;
  if (req.target === 'news') {
    next.news = c.news.map((n) => (n.id === req.targetId
      ? { ...n, title: text.title, body: text.body, quote: text.quote ? { text: text.quote, by: n.quote?.by ?? c.manager } : n.quote, ai: true }
      : n));
  } else if (req.target === 'event') {
    // Las opciones reescritas solo cambian el texto: id y efectos siguen siendo los del juego
    next.events = c.events.map((e) => (e.id === req.targetId ? {
      ...e, title: text.title, body: text.body, ai: true,
      choices: text.options?.length === e.choices.length ? e.choices.map((ch, i) => ({ ...ch, label: text.options![i].label, desc: text.options![i].desc })) : e.choices,
    } : e));
  } else if (req.target === 'chat') {
    // Solo cambia la voz del mensaje del jugador: quién escribe, cuándo y qué se le puede contestar lo decide el juego
    next.chats = Object.fromEntries(Object.entries(c.chats ?? {}).map(([id, t]) => [id, t.msgs.some((m) => m.id === req.targetId)
      ? { ...t, msgs: t.msgs.map((m) => (m.id === req.targetId ? { ...m, text: text.body, ai: true } : m)) }
      : t]));
  } else if (req.target === 'season' && c.pendingSeason?.story.id === req.targetId) {
    next.pendingSeason = { ...c.pendingSeason, story: { ...c.pendingSeason.story, title: text.title, body: text.body, ai: true } };
  }
  return next;
}

async function request(req: NarrativeRequest, careerId: string): Promise<AiText | null> {
  try {
    const r = await fetch('/api/narrative', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: req.kind, facts: req.facts, careerId }),
    });
    if (r.status === 429) {
      pausedUntil = Date.now() + (Number(r.headers.get('Retry-After')) || 300) * 1000;
      return null;
    }
    const res = r.ok ? ((await r.json()) as { ok: boolean; text?: AiText }) : null;
    return res?.ok && res.text ? res.text : null;
  } catch {
    return null;
  }
}

/** `update` aplica la función sobre el estado más reciente (nunca sobre una copia antigua). */
export function useNarratives(career: Career | null, update: (fn: (c: Career) => Career) => void, enabled: boolean | null) {
  const inflight = useRef(new Set<string>());
  const queue = career?.narratives;
  const careerId = career?.id ?? '';
  useEffect(() => {
    if (!queue?.length || enabled === null) return;
    if (!enabled || Date.now() < pausedUntil) {
      // Sin IA (o limitada): los textos locales se quedan como definitivos.
      update((c) => (c.narratives.length ? { ...c, narratives: [] } : c));
      return;
    }
    for (const req of queue) {
      if (inflight.current.has(req.id) || inflight.current.size >= 2) continue;
      inflight.current.add(req.id);
      request(req, careerId).then((text) => {
        inflight.current.delete(req.id);
        update((c) => applyNarrative(c, req, text));
      });
    }
  }, [queue, enabled, update, careerId]);
}

async function requestDilemma(c: Career): Promise<unknown | null> {
  try {
    const r = await fetch('/api/dilemma', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts: dilemmaFacts(c), careerId: c.id }),
    });
    if (r.status === 429) {
      pausedUntil = Date.now() + (Number(r.headers.get('Retry-After')) || 300) * 1000;
      return null;
    }
    const res = r.ok ? ((await r.json()) as { ok: boolean; dilemma?: unknown }) : null;
    return res?.ok ? res.dilemma ?? null : null;
  } catch {
    return null;
  }
}

/**
 * Con IA, mantiene un dilema inventado en la reserva de la partida para que el motor lo saque cuando toque.
 * Como mucho una petición por jornada (si falla, se reintenta en la siguiente) y nunca en el reto del día.
 */
export function useDilemmaPool(career: Career | null, update: (fn: (c: Career) => Career) => void, enabled: boolean | null) {
  const busy = useRef(false);
  const tried = useRef('');
  const need = !!career && career.phase === 'season' && !career.daily && (career.dilemmas?.length ?? 0) < 1;
  const turn = career ? `${career.id}:${career.season}:${career.md}` : '';
  const latest = useRef(career);
  latest.current = career;
  useEffect(() => {
    const c = latest.current;
    if (!need || !enabled || !c || busy.current || tried.current === turn || Date.now() < pausedUntil) return;
    busy.current = true;
    tried.current = turn;
    requestDilemma(c).then((d) => {
      busy.current = false;
      if (d) update((cur) => queueDilemma(cur, d));
    });
  }, [need, enabled, turn, update]);
}
