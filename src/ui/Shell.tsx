import { useState, type ReactNode } from 'react';
import type { Career } from '../game/types';
import { DIVISION_NAME } from '../game/data';
import { nextFixture, positionLabel, totalMatchdays, userClub } from '../game/league';
import { awaitingReply } from '../game/vestuario';
import { fmtMoney } from '../game/common';
import { Crest, Icon, PressSeal, seasonLabel, type AiState } from './kit';
import { SettingsModal } from './Settings';

export type Screen = 'inicio' | 'plantilla' | 'vestuario' | 'tacticas' | 'jugada' | 'club' | 'fichajes' | 'liga' | 'noticias' | 'logros';

const NAV: { id: Screen; label: string; icon: string }[] = [
  { id: 'inicio', label: 'Inicio', icon: 'home' },
  { id: 'plantilla', label: 'Plantilla', icon: 'squad' },
  { id: 'vestuario', label: 'Vestuario', icon: 'chat' },
  { id: 'tacticas', label: 'Tácticas', icon: 'tactics' },
  { id: 'jugada', label: 'Jugada', icon: 'bolt' },
  { id: 'club', label: 'Club', icon: 'shield' },
  { id: 'fichajes', label: 'Fichajes', icon: 'transfers' },
  { id: 'liga', label: 'Liga', icon: 'table' },
  { id: 'noticias', label: 'Noticias', icon: 'news' },
  { id: 'logros', label: 'Logros', icon: 'trophy' },
];

const TITLES: Record<Screen, string> = {
  inicio: 'Despacho del míster', plantilla: 'Plantilla', vestuario: 'Vestuario', tacticas: 'Pizarra táctica', jugada: 'La última jugada', club: 'El club', fichajes: 'Mercado de fichajes',
  liga: 'Competiciones', noticias: 'Sala de prensa', logros: 'Logros y legado',
};

export function Shell({ career, screen, go, onPlay, onQuickSim, onAbandon, ai, children }: {
  career: Career; screen: Screen; go: (s: Screen) => void; onPlay: () => void; onQuickSim: () => void; onAbandon: () => void; ai: AiState; children: ReactNode;
}) {
  const club = userClub(career);
  const pos = positionLabel(career);
  const halftime = !!career.pendingMatch;
  const pending = career.events.length > 0 && !halftime;
  const fx = nextFixture(career);
  const badge = (id: Screen) => (id === 'fichajes' ? career.offers.length : id === 'vestuario' ? awaitingReply(career) : 0);

  const [settings, setSettings] = useState(false);
  return (
    <div className="app" style={{ ['--club-a' as string]: club.colors[0], ['--club-b' as string]: club.colors[1] }}>
      <aside className="sidebar">
        <div className="side-club">
          <Crest club={club} size={52} />
          <div>
            <div className="side-club-name">{club.name}</div>
            <div className="side-club-meta">{pos} · {DIVISION_NAME[club.division]}</div>
          </div>
        </div>
        <nav className="side-nav" aria-label="Secciones">
          {NAV.map((n) => (
            <button key={n.id} className={`side-link ${screen === n.id ? 'active' : ''}`} onClick={() => go(n.id)} aria-current={screen === n.id ? 'page' : undefined}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {badge(n.id) > 0 && <em className="nav-badge">{badge(n.id)}</em>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <PressSeal ai={ai} />
          <div className="side-manager">
            <Icon name="user" size={16} />
            <div>
              <b>{career.manager}</b>
              <span>{career.daily ? 'Reto diario · ' : ''}{{ facil: 'Fácil', normal: 'Normal', dificil: 'Difícil' }[career.difficulty]}</span>
            </div>
          </div>
          <button className="side-new" onClick={() => setSettings(true)}><Icon name="settings" size={15} /> Ajustes y copia</button>
          <button className="side-new" onClick={onAbandon}><Icon name="logout" size={15} /> Abandonar carrera</button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <span className="kicker">Temporada {seasonLabel(career.year)} · Jornada {Math.min(career.md, totalMatchdays(career))} de {totalMatchdays(career)}</span>
            <h1>{TITLES[screen]}</h1>
          </div>
          <div className="topbar-right">
            <div className="top-stat" title="Caja del club">
              <span>Caja</span>
              <b className={career.balance < 0 ? 'neg' : ''}>{fmtMoney(career.balance)}</b>
            </div>
            <div className="top-stat hide-sm" title="Confianza de la junta">
              <span>Junta</span>
              <b className={career.board.confidence < 30 ? 'neg' : career.board.confidence > 65 ? 'pos' : ''}>{Math.round(career.board.confidence)}</b>
            </div>
            {/* En Inicio manda el ticket de entrada: la cabecera no repite sus botones */}
            {!(screen === 'inicio' && fx) && <>
              <button className="btn btn-ghost btn-quick" onClick={onQuickSim} disabled={!fx || pending || halftime} title="Juega las jornadas seguidas y se detiene ante la próxima decisión, oferta o final de temporada">
                <Icon name="bolt" size={14} /> Simular hasta decisión
              </button>
              <button className={`btn btn-play ${pending ? 'btn-pending' : ''}`} onClick={onPlay} disabled={!fx && !pending && !halftime}>
                {halftime ? <><Icon name="play" size={14} /> Continuar partido</> : pending ? <><Icon name="alert" size={16} /> Decisión pendiente</> : <><Icon name="play" size={14} /> Jugar jornada</>}
              </button>
            </>}
          </div>
        </header>
        <div className="mobile-head">
          <Crest club={club} size={34} />
          <div className="mobile-head-txt">
            <b>{club.name}</b>
            <span>{pos} {DIVISION_NAME[club.division]} · J{Math.min(career.md, totalMatchdays(career))} · {fmtMoney(career.balance)}</span>
          </div>
          <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Ajustes y copia de la partida" title="Ajustes"><Icon name="settings" size={18} /></button>
          <button className="icon-btn" onClick={onAbandon} aria-label="Abandonar carrera" title="Abandonar carrera"><Icon name="logout" size={18} /></button>
        </div>
        <main className="content" key={screen}>{children}</main>
      </div>

      <nav className="bottom-nav" aria-label="Secciones">
        {NAV.map((n) => (
          <button key={n.id} className={screen === n.id ? 'active' : ''} onClick={() => go(n.id)}>
            <Icon name={n.icon} size={20} />
            <span>{n.label}</span>
            {badge(n.id) > 0 && <em className="nav-badge">{badge(n.id)}</em>}
          </button>
        ))}
      </nav>
      {/* En la pizarra de jugadas el botón flotante taparía los controles (y jugar la jornada a mitad de una partida sería un error) */}
      {screen !== 'jugada' && <button className={`fab-play ${pending ? 'btn-pending' : ''}`} onClick={onPlay} aria-label={pending ? 'Resolver decisión pendiente' : 'Jugar jornada'}>
        {pending ? <Icon name="alert" size={22} /> : <Icon name="play" size={20} />}
      </button>}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}
