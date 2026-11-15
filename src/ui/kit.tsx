import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { Player, Position } from '../game/types';
import { positionFit } from '../game/team';
import { FLAGS } from '../game/data';

// Los escudos son pixel art generado (art.tsx); se reexportan aquí para no tocar cada pantalla.
export { Crest } from './art';

// ——— Iconos lineales propios ———
const ICONS: Record<string, ReactNode> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  squad: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.2c2.8.3 5 2.7 5 5.8" /></>,
  tactics: <><rect x="3" y="3" width="18" height="18" rx="1.5" /><path d="M3 12h18M12 3v18" /><circle cx="12" cy="12" r="3" /></>,
  transfers: <><path d="M4 8h13l-3-3M20 16H7l3 3" /></>,
  table: <><path d="M4 5h16M4 10h16M4 15h16M4 20h16M8 5v15" /></>,
  news: <><rect x="3" y="4" width="15" height="16" rx="1" /><path d="M18 8h3v10a2 2 0 0 1-2 2M7 8h7M7 12h7M7 16h4" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a3 3 0 0 0 4 3M16 6h4v1a3 3 0 0 1-4 3M12 13v4M8 20h8M9 17h6" /></>,
  play: <path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none" />,
  ball: <><circle cx="12" cy="12" r="9" /><path d="M12 7l4 3-1.5 4.5h-5L8 10zM12 7V3M16 10l4-1M14.5 14.5L17 18M9.5 14.5L7 18M8 10L4 9" /></>,
  card: <rect x="7" y="3" width="10" height="18" rx="1.5" fill="currentColor" stroke="none" />,
  cross: <path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-6h6z" fill="currentColor" stroke="none" />,
  glove: <path d="M7 21v-6L4 11V8a1.5 1.5 0 0 1 3 0v2V5a1.5 1.5 0 0 1 3 0v5V4a1.5 1.5 0 0 1 3 0v6V6a1.5 1.5 0 0 1 3 0v8l-2 3v4z" />,
  post: <path d="M5 21V5h14v16" />,
  whistle: <><circle cx="9" cy="14" r="5" /><path d="M13 11l8-4v4l-6 2" /></>,
  arrowUp: <path d="M12 19V5M5 12l7-7 7 7" />,
  arrowDown: <path d="M12 5v14M5 12l7 7 7-7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12l5 5 9-10" />,
  alert: <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" /></>,
  coin: <><circle cx="12" cy="12" r="9" /><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .9-3 2s1 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor" stroke="none" />,
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" />,
  lock: <><rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></>,
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  settings: <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />,
  logout: <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />,
  chat: <><path d="M4 5h16v11H10l-5 4v-4H4z" /><path d="M8 9.5h8M8 12.5h5" /></>,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  doc: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" /></>,
  pulse: <path d="M3 12h4l2-5 4 10 2-5h6" />,
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
};

export function Icon({ name, size = 18, className }: { name: keyof typeof ICONS | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

// ——— Piezas de datos ———
export const ovrTier = (v: number) => (v >= 80 ? 'elite' : v >= 75 ? 'great' : v >= 70 ? 'good' : v >= 64 ? 'ok' : 'low');

export function Ovr({ value, size = 'md', label }: { value: number; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  return <span className={`ovr ovr-${ovrTier(value)} ovr-${size}`} title={label}>{Math.round(value)}</span>;
}

export function Nat({ code }: { code: string }) {
  const [a, b] = FLAGS[code] ?? ['#555', '#999'];
  return (
    <span className="nat" title={code}>
      <i style={{ background: `linear-gradient(180deg, ${a} 0 50%, ${b} 50% 100%)` }} />
      {code}
    </span>
  );
}

export function Meter({ value, max = 100, tone, label, compact }: { value: number; max?: number; tone?: 'green' | 'amber' | 'red' | 'auto' | 'gold'; label?: string; compact?: boolean }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const t = tone === 'auto' || !tone ? (pct >= 66 ? 'green' : pct >= 40 ? 'amber' : 'red') : tone;
  return (
    <span className={`meter ${compact ? 'meter-compact' : ''}`} title={label ?? `${Math.round(value)}/${max}`}>
      <span className={`meter-fill meter-${t}`} style={{ transform: `scaleX(${pct / 100})` }} />
    </span>
  );
}

export function FormChips({ form }: { form: ('W' | 'D' | 'L')[] }) {
  const lbl = { W: 'V', D: 'E', L: 'D' };
  return (
    <span className="formchips">
      {form.length === 0 && <span className="muted">—</span>}
      {form.map((r, i) => <span key={i} className={`fc fc-${r}`}>{lbl[r]}</span>)}
    </span>
  );
}

export function FormValue({ value }: { value: number }) {
  const cls = value >= 7.2 ? 'pos' : value <= 6 ? 'neg' : '';
  return <span className={`num ${cls}`}>{value.toFixed(1)}</span>;
}

export function Rating({ value, mvp }: { value: number; mvp?: boolean }) {
  const cls = value >= 8 ? 'r-top' : value >= 7 ? 'r-good' : value >= 6 ? 'r-mid' : 'r-low';
  return <span className={`rating ${cls} ${mvp ? 'r-mvp' : ''}`}>{value.toFixed(1)}</span>;
}

export function StatusIcons({ p }: { p: Player }) {
  if (!p.out) return null;
  if (p.out.kind === 'permiso') return <span className="status st-away" title={`Ausente con permiso (${p.out.matches})`}><Icon name="user" size={11} />{p.out.matches}</span>;
  return p.out.kind === 'lesion'
    ? <span className="status st-inj" title={`Lesionado (${p.out.matches} partidos)`}><Icon name="cross" size={11} />{p.out.matches}</span>
    : <span className="status st-sus" title={`Sancionado (${p.out.matches})`}><Icon name="card" size={11} />{p.out.matches}</span>;
}

const FIT_LABEL = { natural: 'Natural', adaptable: 'Adaptable', fuera: 'Fuera de puesto' };
const FIT_SHORT = { natural: 'Nat', adaptable: 'Adapt', fuera: 'Fuera' };
/** NATURAL · ADAPTABLE −n · FUERA DE PUESTO −n, con la penalización real. */
export function FitTag({ pos, slot, compact }: { pos: Position; slot: Position; compact?: boolean }) {
  const { fit, penalty } = positionFit(pos, slot);
  return (
    <span className={`fit fit-${fit}`} title={penalty ? `Juega de ${pos}: en ${slot} rinde ${penalty} puntos menos` : `${slot} es su puesto natural`}>
      {(compact ? FIT_SHORT : FIT_LABEL)[fit]}{penalty ? ` −${penalty}` : ''}
    </span>
  );
}

export function Tag({ tone = 'neu', children }: { tone?: 'pos' | 'neg' | 'neu' | 'gold' | 'ai'; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function AiBadge({ ai }: { ai: boolean }) {
  return ai ? <span className="ai-badge" title="Texto generado por IA a partir de hechos del motor"><Icon name="spark" size={11} />IA</span> : null;
}

export type AiState = { ai: boolean; model: string | null } | null;

/** Pie de imprenta de la Gaceta: quién la redacta. La explicación sale al pasar el ratón (title) o al tocar (popover nativo). */
export function PressSeal({ ai }: { ai: AiState }) {
  const id = useId();
  const on = !!ai?.ai;
  const label = ai === null ? 'Conectando con la redacción…' : on ? 'Teletipo IA conectado' : 'Imprenta de archivo · sin conexión IA';
  const help = ai === null
    ? 'Comprobando si hay una IA disponible para redactar la Gaceta.'
    : on
      ? `Crónicas, noticias y escenas las redacta Claude (${ai.model}) a partir de los hechos del juego. Antes de publicar se comprueban cifras y nombres; si algo no cuadra o la IA falla, la Gaceta tira de su archivo. Privacidad: para redactar, el servidor envía a Anthropic hechos de la partida, entre ellos el nombre de míster que escribiste; no hay cuentas ni otros datos personales.`
      : 'La Gaceta se escribe con las plantillas del propio juego: no hay ninguna IA conectada y todo funciona igual. Para que la redacte Claude, copia .env.example como .env, añade tu ANTHROPIC_API_KEY y reinicia el servidor (npm run dev).';
  return (
    <>
      <button type="button" className={`press-seal ${on ? 'on' : ''}`} popoverTarget={id} title={help}>
        <Icon name={on ? 'spark' : 'news'} size={12} /> {label}
      </button>
      <div id={id} popover="auto" className="press-pop">
        <b>{label}</b>
        <p>{help}</p>
      </div>
    </>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ children, onClose, wide, labelledBy }: { children: ReactNode; onClose?: () => void; wide?: boolean; labelledBy?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!onClose) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  // Foco: entra en el diálogo, el tabulador no se escapa al contenido de detrás y al cerrar vuelve a quien lo abrió
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.contains(document.activeElement)) el.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1], now = document.activeElement;
      if (e.shiftKey && (now === first || now === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
    };
    el.addEventListener('keydown', trap);
    return () => {
      el.removeEventListener('keydown', trap);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={box} tabIndex={-1} className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {onClose && <button className="modal-x" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>}
        {children}
      </div>
    </div>
  );
}

export function SectionHead({ label, right }: { label: string; right?: ReactNode }) {
  return <div className="sec-head"><h3>{label}</h3>{right}</div>;
}

export const fmtMin = (m: number) => (m > 90 ? `90+${m - 90}'` : `${m}'`);
export const seasonLabel = (year: number) => `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
