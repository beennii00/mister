// API de MÍSTER (sin el servidor de Vite, para poder probarla aislada).
import express, { type Request } from 'express';
import { NARRATIVE_KINDS, aiStatus, aiEnabled, inventDilemma, narrate, type NarrativeKind } from './ai';
import { UsageLimiter, limitsFromEnv, type Denial } from './limits';

const MAX_FACTS_CHARS = 8000;
const MAX_STRING = 1500;

/** Solo se aceptan peticiones del propio juego (el navegador envía estas cabeceras). */
function crossSite(req: Request): boolean {
  const site = req.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return true;
  const origin = req.get('origin');
  if (!origin) return false;
  try { return new URL(origin).host !== req.get('host'); } catch { return true; }
}

function tooDeepOrLong(v: unknown, depth = 0): boolean {
  if (depth > 5) return true;
  if (typeof v === 'string') return v.length > MAX_STRING;
  if (Array.isArray(v)) return v.length > 40 || v.some((x) => tooDeepOrLong(x, depth + 1));
  if (v && typeof v === 'object') return Object.values(v).some((x) => tooDeepOrLong(x, depth + 1));
  return false;
}

/** Hechos y partida de una petición a la IA (comunes a la narrativa y a los dilemas). */
export function parseFactsBody(body: unknown): { facts: Record<string, unknown>; careerId: string } | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!b.facts || typeof b.facts !== 'object' || Array.isArray(b.facts)) return 'Faltan los hechos';
  if (JSON.stringify(b.facts).length > MAX_FACTS_CHARS || tooDeepOrLong(b.facts)) return 'Hechos demasiado grandes';
  const careerId = typeof b.careerId === 'string' && /^[\w-]{1,64}$/.test(b.careerId) ? b.careerId : 'anonima';
  return { facts: b.facts as Record<string, unknown>, careerId };
}

export function parseNarrativeBody(body: unknown): { kind: NarrativeKind; facts: Record<string, unknown>; careerId: string } | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!NARRATIVE_KINDS.includes(b.kind as NarrativeKind)) return 'Tipo de texto no válido';
  const parsed = parseFactsBody(body);
  return typeof parsed === 'string' ? parsed : { kind: b.kind as NarrativeKind, ...parsed };
}

export function createApp(limiter = new UsageLimiter(limitsFromEnv())) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1); // detrás de un proxy, para que req.ip sea la IP real
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use('/api', express.json({ limit: '16kb' }));

  app.get('/api/status', (_req, res) => res.json(aiStatus()));

  app.post('/api/narrative', async (req, res) => {
    if (crossSite(req)) {
      res.status(403).json({ ok: false, error: 'Origen no permitido' });
      return;
    }
    const parsed = parseNarrativeBody(req.body);
    if (typeof parsed === 'string') {
      res.status(400).json({ ok: false, error: parsed });
      return;
    }
    if (!aiEnabled()) {
      res.json({ ok: false });
      return;
    }
    const deny = (d: Denial) => {
      res.setHeader('Retry-After', String(d.retryAfter));
      res.status(429).json({ ok: false, error: 'Límite de uso de la IA alcanzado', scope: d.scope });
    };
    const ipDenied = limiter.hitIp(req.ip ?? 'desconocida');
    if (ipDenied) return deny(ipDenied);
    let denied: Denial | null = null;
    const text = await narrate(parsed.kind, parsed.facts, () => {
      const r = limiter.takeModelCall(parsed.careerId, req.ip ?? 'desconocida');
      if (!r.ok) denied = r;
      return r.ok;
    });
    if (denied) return deny(denied);
    res.json(text ? { ok: true, text } : { ok: false });
  });

  // Dilemas nuevos para la reserva del juego: mismos filtros y presupuestos que la narrativa
  app.post('/api/dilemma', async (req, res) => {
    if (crossSite(req)) {
      res.status(403).json({ ok: false, error: 'Origen no permitido' });
      return;
    }
    const parsed = parseFactsBody(req.body);
    if (typeof parsed === 'string') {
      res.status(400).json({ ok: false, error: parsed });
      return;
    }
    if (!aiEnabled()) {
      res.json({ ok: false });
      return;
    }
    const deny = (d: Denial) => {
      res.setHeader('Retry-After', String(d.retryAfter));
      res.status(429).json({ ok: false, error: 'Límite de uso de la IA alcanzado', scope: d.scope });
    };
    const ipDenied = limiter.hitIp(req.ip ?? 'desconocida');
    if (ipDenied) return deny(ipDenied);
    let denied: Denial | null = null;
    const dilemma = await inventDilemma(parsed.facts, () => {
      const r = limiter.takeModelCall(parsed.careerId, req.ip ?? 'desconocida');
      if (!r.ok) denied = r;
      return r.ok;
    });
    if (denied) return deny(denied);
    res.json(dilemma ? { ok: true, dilemma } : { ok: false });
  });

  app.use('/api', (_req, res) => res.status(404).json({ ok: false, error: 'No encontrado' }));
  return app;
}
