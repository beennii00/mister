import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { Career, HalftimeChange, MatchResult, Meta } from './game/types';
import { createCareer, kickoffMatchday, resolveMatchMoment, resumeMatch, simulateUntilDecision, type MatchMode, type NewCareerOptions, type QuickSim } from './game/career';
import { acceptJob, startNextSeason } from './game/season';
import { retire } from './game/jobs';
import { positionLabel, userClub } from './game/league';
import { resolveEvent } from './game/events';
import { ACHIEVEMENTS, careerEnd, careerRecord, newlyUnlocked, upsertCareer } from './game/progression';
import { dailyOutcome, recordDailyResult, recordDailyStart } from './game/daily';
import { REV_KEY, clearCareer, downloadSave, exportableSave, loadCareer, loadMeta, readRev, saveMeta, writeCareer, type LoadResult } from './game/save';
import type { TxResult } from './game/transfers';
import { useAiStatus, useDilemmaPool, useNarratives } from './narrativeClient';
import { Onboarding } from './ui/Onboarding';
import { Shell, type Screen } from './ui/Shell';
import { Dashboard } from './ui/Dashboard';
import { Squad } from './ui/Squad';
import { Tactics } from './ui/Tactics';
// Pestañas que no se ven al arrancar: se cargan al abrirlas
const Transfers = lazy(() => import('./ui/Transfers').then((m) => ({ default: m.Transfers })));
const League = lazy(() => import('./ui/League').then((m) => ({ default: m.League })));
const Jugada = lazy(() => import('./ui/Jugada').then((m) => ({ default: m.Jugada })));
import { News } from './ui/News';
import { Achievements } from './ui/Achievements';
const Matchday = lazy(() => import('./ui/Matchday').then((m) => ({ default: m.Matchday })));
import { EventModal, OutcomeModal } from './ui/EventModal';
const SeasonEnd = lazy(() => import('./ui/SeasonEnd').then((m) => ({ default: m.SeasonEnd })));
const GameOver = lazy(() => import('./ui/GameOver').then((m) => ({ default: m.GameOver })));
const Unemployed = lazy(() => import('./ui/Unemployed').then((m) => ({ default: m.Unemployed })));
const Vestuario = lazy(() => import('./ui/Vestuario').then((m) => ({ default: m.Vestuario })));
const ClubPage = lazy(() => import('./ui/ClubPage').then((m) => ({ default: m.ClubPage })));
import { Recovery } from './ui/Recovery';
import { Modal, Icon } from './ui/kit';
import { QuickSimSummary } from './ui/QuickSimSummary';

export interface Toast { id: number; text: string; tone: 'pos' | 'neg' | 'neu' | 'gold' }
export type Notify = (text: string, tone?: Toast['tone']) => void;
/** Los componentes piden una operación; App la ejecuta sobre el estado más reciente. */
export type Act = (op: (c: Career) => TxResult, opts?: { quiet?: boolean }) => TxResult;

let toastSeq = 0;
type Problem = Extract<LoadResult, { status: 'corrupt' | 'future' }>;

export default function App() {
  const [boot] = useState<LoadResult>(loadCareer);
  const [career, setCareerState] = useState<Career | null>(boot.status === 'ok' ? boot.career : null);
  const [problem, setProblem] = useState<Problem | null>(boot.status === 'corrupt' || boot.status === 'future' ? boot : null);
  const [meta, setMeta] = useState<Meta>(loadMeta);
  const [screen, setScreen] = useState<Screen>('inicio');
  const [matchOpen, setMatchOpen] = useState(() => boot.status === 'ok' && !!boot.career.pendingMatch);
  const [quick, setQuick] = useState<QuickSim | null>(null);
  const [live, setLive] = useState<MatchResult | null>(null);
  const [liveFrom, setLiveFrom] = useState(45);   // minuto desde el que se retransmite el último tramo
  const [eventHidden, setEventHidden] = useState(false);
  const [outcome, setOutcome] = useState<{ label: string; text: string } | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [stale, setStale] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const ai = useAiStatus();
  const toasted = useRef(new Set<string>());

  // Fuente única de verdad para las acciones: siempre el estado más reciente.
  const careerRef = useRef(career);
  const revRef = useRef(boot.status === 'ok' ? boot.rev : readRev());
  const savedRef = useRef<Career | null>(career); // lo que ya está en disco: no se reescribe
  const warnedRef = useRef(false);

  const commit = useCallback((next: Career | null) => {
    careerRef.current = next;
    setCareerState(next);
  }, []);
  const update = useCallback((fn: (c: Career) => Career) => {
    const cur = careerRef.current;
    if (cur) commit(fn(cur));
  }, [commit]);

  useNarratives(career, update, ai ? ai.ai : null);
  useDilemmaPool(career, update, ai ? ai.ai : null);

  const notify: Notify = useCallback((text, tone = 'neu') => {
    const id = ++toastSeq;
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  // Guardado con control de revisión: si otra pestaña escribió antes, no se sobrescribe.
  useEffect(() => {
    if (!career || stale || career === savedRef.current) return;
    const r = writeCareer(career, revRef.current);
    if (r.ok) {
      revRef.current = r.rev;
      savedRef.current = career;
    } else if (r.reason === 'conflict') {
      setStale(true);
    } else if (!warnedRef.current) {
      warnedRef.current = true;
      notify(r.reason === 'quota' ? 'No se pudo guardar: el almacenamiento del navegador está lleno.' : 'Este navegador no permite guardar: la partida se perderá al cerrar.', 'neg');
    }
  }, [career, stale, notify]);

  // Otra pestaña ha guardado: esta deja de escribir hasta cargar la versión más reciente.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === REV_KEY && Number(e.newValue) !== revRef.current) setStale(true);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  useEffect(() => saveMeta(meta), [meta]);

  // Logros: se evalúan sobre el estado real (al cerrar el partido, para no destripar el resultado)
  useEffect(() => {
    if (!career || matchOpen || quick) return;
    const ids = newlyUnlocked(career, meta).filter((id) => !toasted.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => toasted.current.add(id));
    const club = userClub(career).name;
    setMeta((m) => ({ ...m, unlocked: { ...m.unlocked, ...Object.fromEntries(ids.map((id) => [id, { season: career.season, club, date: new Date().toISOString(), career: career.id }])) } }));
    for (const id of ids) notify(`Logro desbloqueado: ${ACHIEVEMENTS.find((a) => a.id === id)!.name}`, 'gold');
  }, [career, meta, notify, matchOpen, quick]);

  // Reto del día: el primer resultado de la fecha queda registrado (los intentos siguientes no lo cambian)
  useEffect(() => {
    const out = career && dailyOutcome(career);
    if (!career?.dailyDate || !out?.done || career.dailyAttempt !== 1) return;
    setMeta((m) => recordDailyResult(m, career.dailyDate!, out));
  }, [career]);

  // Historial de carreras terminadas (cese o retirada). Una carrera recuperada sustituye su ficha de «Abandonada».
  useEffect(() => {
    if (career?.phase !== 'fired' || meta.careers.some((x) => x.id === career.id && x.end !== 'Abandonada')) return;
    setMeta((m) => upsertCareer(m, careerRecord(career, careerEnd(career))));
  }, [career, meta.careers]);

  useEffect(() => { if (career?.events.length === 0) setEventHidden(false); }, [career?.events.length]);

  const reloadFromDisk = () => {
    const res = loadCareer();
    setMatchOpen(false);
    setLive(null);
    setOutcome(null);
    if (res.status === 'ok') {
      revRef.current = res.rev;
      savedRef.current = res.career;
      commit(res.career);
      if (res.career.pendingMatch) setMatchOpen(true);
    } else {
      revRef.current = readRev();
      savedRef.current = null;
      commit(null);
      if (res.status === 'corrupt' || res.status === 'future') setProblem(res);
    }
    setStale(false);
  };

  const start = (o: NewCareerOptions) => {
    if (o.daily && o.dailyDate && o.dailyScenario) setMeta((m) => recordDailyStart(m, o.dailyDate!, o.dailyScenario!));
    commit(createCareer(o));
    setScreen('inicio');
    notify('Contrato firmado. ¡Bienvenido, míster!', 'pos');
  };

  const adopt = (c: Career, msg: string) => {
    setProblem(null);
    // Si vuelve una carrera abandonada, sigue en juego: fuera su ficha de «Abandonada» del historial
    setMeta((m) => ({ ...m, careers: m.careers.filter((x) => !(x.id === c.id && x.end === 'Abandonada')) }));
    commit(c);
    setScreen('inicio');
    notify(msg, 'pos');
  };

  const abandon = () => {
    const cur = careerRef.current;
    if (cur && cur.phase !== 'fired') setMeta((m) => upsertCareer(m, careerRecord(cur, 'Abandonada')));
    revRef.current = clearCareer(); // copia de seguridad + borrado explícito
    savedRef.current = null;
    commit(null);
    setConfirmNew(false);
    setMatchOpen(false);
    setLive(null);
  };

  const act: Act = useCallback((op, opts) => {
    const cur = careerRef.current!;
    const r = op(cur);
    if (r.career !== cur) commit(r.career);
    if (!opts?.quiet) notify(r.msg, r.ok ? 'pos' : 'neg'); // quiet: la propia escena anuncia el resultado
    return r;
  }, [commit, notify]);

  const mutate = useCallback((fn: (c: Career) => void) => update((c) => {
    const n = structuredClone(c);
    fn(n);
    return n;
  }), [update]);

  const choose = (eventId: string, choiceId: string) => {
    const cur = careerRef.current!;
    const ev = cur.events.find((e) => e.id === eventId);
    const r = resolveEvent(cur, eventId, choiceId);
    if (r.blocked || !ev) {
      notify(r.outcome || 'Esa opción ya no está disponible.', 'neg');
      return;
    }
    commit(r.career);
    setOutcome({ label: ev.choices.find((x) => x.id === choiceId)!.label, text: r.outcome });
  };

  // Primera parte: el partido queda guardado en el descanso (recargar no permite repetirlo).
  const play = (mode: MatchMode = 'sim') => {
    const cur = careerRef.current;
    if (!cur) return;
    try {
      commit(kickoffMatchday(cur, mode).career);
      setLive(null);
    } catch (e) {
      notify((e as Error).message, 'neg');
    }
  };

  const resume = (change: HalftimeChange) => {
    const cur = careerRef.current;
    if (!cur?.pendingMatch) return;
    try {
      const out = resumeMatch(cur, change);
      commit(out.career);
      if (out.result) { setLiveFrom(45); setLive(out.result); }
    } catch (e) {
      notify((e as Error).message, 'neg');
    }
  };

  // Ocasión clave de la pizarra: se resuelve y el partido sigue hasta la próxima parada (otra ocasión, el descanso o el final)
  const moment = (success: boolean, scorerId?: string) => {
    const cur = careerRef.current;
    if (!cur?.pendingMatch) return;
    try {
      const from = cur.pendingMatch.live.minute;
      const out = resolveMatchMoment(cur, success, scorerId);
      commit(out.career);
      if (out.result) { setLiveFrom(from); setLive(out.result); }
    } catch (e) {
      notify((e as Error).message, 'neg');
    }
  };

  const openMatch = () => {
    const cur = careerRef.current;
    if (!cur) return;
    if (cur.events.length && !cur.pendingMatch) { setEventHidden(false); return; }
    setLive(null);
    setMatchOpen(true);
  };

  const quickSim = () => {
    const cur = careerRef.current;
    if (!cur || cur.pendingMatch) return;
    if (cur.events.length) { setEventHidden(false); return; }
    try {
      const res = simulateUntilDecision(cur);
      commit(res.career);
      setQuick(res);
    } catch (e) {
      notify((e as Error).message, 'neg');
    }
  };

  if (!career) {
    if (problem) return <><Recovery problem={problem} onNew={() => setProblem(null)} onRestored={(c) => adopt(c, 'Partida recuperada.')} /><Toasts toasts={toasts} /></>;
    return <><Onboarding meta={meta} setMeta={setMeta} onStart={start} onRestore={(c) => adopt(c, 'Carrera recuperada.')} onError={(m) => notify(m, 'neg')} /><Toasts toasts={toasts} /></>;
  }

  let base;
  if (career.phase === 'fired') base = <GameOver career={career} meta={meta} onNew={abandon} />;
  else if (career.phase === 'unemployed') {
    base = <Unemployed career={career} onAccept={(id) => { update((c) => acceptJob(c, id)); setScreen('inicio'); notify('Nuevo banquillo. ¡A trabajar!', 'pos'); }} onRetire={() => update(retire)} />;
  } else if (career.phase === 'season_end') {
    base = <SeasonEnd career={career} onNext={(ids, clubId) => { update((c) => startNextSeason(c, ids, clubId)); setScreen('inicio'); notify(clubId ? 'Nuevo banquillo. ¡Arranca la temporada!' : '¡Arranca la nueva temporada!', 'pos'); }} />;
  }
  else {
    const page = {
      inicio: <Dashboard career={career} go={setScreen} onPlay={openMatch} onQuickSim={quickSim} />,
      plantilla: <Squad career={career} act={act} go={setScreen} />,
      vestuario: <Vestuario career={career} act={act} mutate={mutate} />,
      tacticas: <Tactics career={career} mutate={mutate} />,
      club: <ClubPage career={career} act={act} />,
      fichajes: <Transfers career={career} act={act} />,
      liga: <League career={career} />,
      noticias: <News career={career} ai={ai} />,
      logros: <Achievements career={career} meta={meta} setMeta={setMeta} notify={notify} />,
      jugada: <Jugada career={career} meta={meta} setMeta={setMeta} update={update} notify={notify} />,
    }[screen];
    base = (
      <Shell career={career} screen={screen} go={setScreen} onPlay={openMatch} onQuickSim={quickSim} onAbandon={() => setConfirmNew(true)} ai={ai}>
        <Suspense fallback={<div className="screen-loading" role="status">Cargando…</div>}>{page}</Suspense>
      </Shell>
    );
  }

  return (
    <Suspense fallback={<div className="screen-loading" role="status">Cargando…</div>}>
      {base}
      {matchOpen && (
        <Matchday
          career={career}
          result={live}
          from={liveFrom}
          onKickoff={play}
          onResume={resume}
          onMoment={moment}
          onClose={() => { if (!careerRef.current?.pendingMatch) { setMatchOpen(false); setLive(null); } }}
          onTactics={() => { setMatchOpen(false); setScreen('tacticas'); }}
        />
      )}
      {quick && <QuickSimSummary career={career} sim={quick} onClose={() => setQuick(null)} />}
      {outcome && <OutcomeModal label={outcome.label} text={outcome.text} onClose={() => setOutcome(null)} />}
      {!outcome && !quick && !matchOpen && career.phase === 'season' && career.events[0] && !eventHidden && (
        <EventModal key={career.events[0].id} career={career} event={career.events[0]} onChoose={(id) => choose(career.events[0].id, id)} onLater={() => setEventHidden(true)} />
      )}
      {confirmNew && (
        <Modal onClose={() => setConfirmNew(false)} labelledBy="confirm-title">
          <div className="confirm">
            <span className="kicker kicker-red"><Icon name="alert" size={14} /> Abandonar carrera</span>
            <h2 id="confirm-title">¿Dejar el banquillo de {userClub(career).name}?</h2>
            <p>La carrera (temporada {career.season}, {positionLabel(career)}) deja de estar activa y vuelves a la pantalla de inicio. <b>Al recargar no se volverá a abrir.</b></p>
            <p>Guardamos una copia de seguridad: podrás recuperarla desde la pantalla de inicio («Recuperar la carrera anterior») hasta que empieces otra, o descargarla ahora.</p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" onClick={() => { const raw = exportableSave(); if (raw) downloadSave(raw); }}>Descargar copia</button>
              <button className="btn btn-ghost" onClick={() => setConfirmNew(false)}>Seguir jugando</button>
              <button className="btn btn-danger" onClick={abandon}>Abandonar carrera</button>
            </div>
          </div>
        </Modal>
      )}
      {stale && (
        <Modal labelledBy="stale-title">
          <div className="confirm">
            <span className="kicker kicker-amber"><Icon name="alert" size={14} /> Otra pestaña</span>
            <h2 id="stale-title">La partida ha cambiado en otra pestaña</h2>
            <p>Para no perder ni duplicar progreso, MÍSTER solo guarda desde una pestaña a la vez. Esta pestaña ha dejado de guardar.</p>
            <div className="confirm-actions">
              <button className="btn btn-primary" onClick={reloadFromDisk} autoFocus>Cargar la versión más reciente</button>
            </div>
          </div>
        </Modal>
      )}
      <Toasts toasts={toasts} />
    </Suspense>
  );
}

function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          {t.tone === 'gold' && <Icon name="trophy" size={16} />}
          {t.text}
        </div>
      ))}
    </div>
  );
}
