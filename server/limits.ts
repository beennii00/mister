// Límites de uso de la IA en memoria (ventanas deslizantes).
// ponytail: memoria de un solo proceso; con varias instancias haría falta un almacén compartido (p. ej. Redis).
export interface Limits {
  ipPerHour: number;      // peticiones HTTP por IP y hora (incluye aciertos de caché)
  careerPerDay: number;   // llamadas reales al modelo por partida y día (el id de partida lo pone el cliente: orienta, no protege)
  ipModelPerDay: number;  // llamadas reales al modelo por IP y día (este sí frena a quien cambia de id de partida)
  globalPerDay: number;   // llamadas reales al modelo por día en todo el servidor (techo de coste)
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const envNum = (v: string | undefined, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export const limitsFromEnv = (): Limits => ({
  ipPerHour: envNum(process.env.AI_LIMIT_IP_HOUR, 60),
  careerPerDay: envNum(process.env.AI_LIMIT_CAREER_DAY, 80),
  ipModelPerDay: envNum(process.env.AI_LIMIT_IP_DAY, 150),
  globalPerDay: envNum(process.env.AI_LIMIT_DAY, 400),
});

export type Denial = { ok: false; scope: 'ip' | 'ip-dia' | 'career' | 'global'; retryAfter: number };

export class UsageLimiter {
  private ips = new Map<string, number[]>();
  private careers = new Map<string, number[]>();
  private ipCalls = new Map<string, number[]>();
  private global: number[] = [];
  private ops = 0;

  constructor(private cfg: Limits, private now: () => number = Date.now) {}

  private window(list: number[], span: number) {
    const t = this.now() - span;
    while (list.length && list[0] <= t) list.shift();
    return list;
  }

  private retry(list: number[], span: number) {
    return Math.max(1, Math.ceil((list[0] + span - this.now()) / 1000));
  }

  private sweep() {
    if (++this.ops % 500) return;
    for (const [k, v] of this.ips) if (!this.window(v, HOUR).length) this.ips.delete(k);
    for (const [k, v] of this.careers) if (!this.window(v, DAY).length) this.careers.delete(k);
    for (const [k, v] of this.ipCalls) if (!this.window(v, DAY).length) this.ipCalls.delete(k);
  }

  /** Registra una petición de una IP. Devuelve la denegación si supera el límite. */
  hitIp(ip: string): Denial | null {
    this.sweep();
    const list = this.window(this.ips.get(ip) ?? [], HOUR);
    this.ips.set(ip, list);
    if (list.length >= this.cfg.ipPerHour) return { ok: false, scope: 'ip', retryAfter: this.retry(list, HOUR) };
    list.push(this.now());
    return null;
  }

  /** Reserva una llamada real al modelo para una partida (y una IP, si se conoce). */
  takeModelCall(careerId: string, ip?: string): { ok: true } | Denial {
    const g = this.window(this.global, DAY);
    if (g.length >= this.cfg.globalPerDay) return { ok: false, scope: 'global', retryAfter: this.retry(g, DAY) };
    const byIp = ip ? this.window(this.ipCalls.get(ip) ?? [], DAY) : null;
    if (ip && byIp) {
      this.ipCalls.set(ip, byIp);
      if (byIp.length >= this.cfg.ipModelPerDay) return { ok: false, scope: 'ip-dia', retryAfter: this.retry(byIp, DAY) };
    }
    const list = this.window(this.careers.get(careerId) ?? [], DAY);
    this.careers.set(careerId, list);
    if (list.length >= this.cfg.careerPerDay) return { ok: false, scope: 'career', retryAfter: this.retry(list, DAY) };
    const t = this.now();
    list.push(t);
    g.push(t);
    byIp?.push(t);
    return { ok: true };
  }
}
