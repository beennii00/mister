import { useEffect, useId, type ReactNode } from 'react';
import type { ClubIdentity, Player } from '../game/types';
import { FLAGS } from '../game/data';

// ——— Escudos SVG generados ———
const SHIELD = 'M50 3 L93 15 V50 C93 77 74 92 50 98 C26 92 7 77 7 50 V15 Z';

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function Crest({ club, size = 40, className }: { club: Pick<ClubIdentity, 'colors' | 'pattern' | 'short'>; size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  const [a, b] = club.colors;
  const pattern = (() => {
    switch (club.pattern) {
      case 'stripes': return [18, 42, 66].map((x) => <rect key={x} x={x} y="0" width="12" height="100" fill={b} />);
      case 'hoops': return [22, 46, 70].map((y) => <rect key={y} x="0" y={y} width="100" height="12" fill={b} />);
      case 'halves': return <rect x="50" y="0" width="50" height="100" fill={b} />;
      case 'sash': return <polygon points="0,18 22,0 100,78 100,100 82,100 0,30" fill={b} />;
      case 'chevron': return <polygon points="0,30 50,62 100,30 100,48 50,80 0,48" fill={b} />;
      case 'quarters': return <><rect x="50" y="0" width="50" height="50" fill={b} /><rect x="0" y="50" width="50" height="50" fill={b} /></>;
      case 'cross': return <><rect x="42" y="0" width="16" height="100" fill={b} /><rect x="0" y="38" width="100" height="16" fill={b} /></>;
      default: return null;
    }
  })();
  const band = luminance(a) > 0.6 ? '#141816' : 'rgba(8,10,9,0.78)';
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`Escudo ${club.short}`}>
      <defs><clipPath id={`s${id}`}><path d={SHIELD} /></clipPath></defs>
      <g clipPath={`url(#s${id})`}>
        <rect width="100" height="100" fill={a} />
        {pattern}
        {size >= 30 && <rect x="0" y="40" width="100" height="22" fill={band} />}
      </g>
      <path d={SHIELD} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="3" />
      <path d={SHIELD} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="1" transform="translate(50 50) scale(0.9) translate(-50 -50)" />
      {size >= 30 && (
        <text x="50" y="57" textAnchor="middle" fontFamily="'Barlow Condensed', sans-serif" fontWeight="800" fontSize="17" letterSpacing="1.5" fill="#f4f1e8">{club.short}</text>
      )}
    </svg>
  );
}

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
  logout: <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />,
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
  return p.out.kind === 'lesion'
    ? <span className="status st-inj" title={`Lesionado (${p.out.matches} partidos)`}><Icon name="cross" size={11} />{p.out.matches}</span>
    : <span className="status st-sus" title={`Sancionado (${p.out.matches})`}><Icon name="card" size={11} />{p.out.matches}</span>;
}

export function Tag({ tone = 'neu', children }: { tone?: 'pos' | 'neg' | 'neu' | 'gold' | 'ai'; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function AiBadge({ ai }: { ai: boolean }) {
  return ai ? <span className="ai-badge" title="Texto generado por IA a partir de hechos del motor"><Icon name="spark" size={11} />IA</span> : null;
}

export function Modal({ children, onClose, wide, labelledBy }: { children: ReactNode; onClose?: () => void; wide?: boolean; labelledBy?: string }) {
  useEffect(() => {
    if (!onClose) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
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
