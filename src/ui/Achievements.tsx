import type { Career, Meta } from '../game/types';
import { club as clubOf } from '../game/league';
import { DIVISION_NAME } from '../game/data';
import { ACHIEVEMENTS, CHALLENGES, PERKS, legacyEarned, legacyPoints } from '../game/progression';
import { objectiveLabel } from '../game/league';
import type { Notify } from '../App';
import { Icon, Meter, SectionHead, Tag, seasonLabel } from './kit';

export function PerkShop({ meta, setMeta, notify, note }: { meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; notify?: Notify; note?: string }) {
  const pts = legacyPoints(meta);
  return (
    <div className="perks">
      {PERKS.map((p) => {
        const owned = meta.perks.includes(p.id);
        return (
          <div key={p.id} className={`perk ${owned ? 'owned' : ''}`}>
            <div>
              <b>{p.name}</b>
              <span>{p.desc}</span>
            </div>
            {owned ? <Tag tone="pos">Activa</Tag> : (
              <button type="button" className="btn btn-ghost btn-sm" disabled={pts < p.cost} onClick={() => { setMeta((m) => ({ ...m, spent: m.spent + p.cost, perks: [...m.perks, p.id] })); notify?.(`Ventaja desbloqueada: ${p.name}`, 'gold'); }}>
                {p.cost} pts
              </button>
            )}
          </div>
        );
      })}
      {note && <p className="muted small">{note}</p>}
    </div>
  );
}

export function Achievements({ career, meta, setMeta, notify }: { career: Career; meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; notify: Notify }) {
  const unlocked = ACHIEVEMENTS.filter((a) => meta.unlocked[a.id]).length;
  return (
    <div className="ach-page">
      <section className="panel legacy">
        <div className="legacy-pts">
          <span className="kicker">Puntos de legado</span>
          <b>{legacyPoints(meta)}</b>
          <span className="muted small">{legacyEarned(meta)} ganados en total · {unlocked}/{ACHIEVEMENTS.length} logros</span>
        </div>
        <div className="legacy-shop">
          <SectionHead label="Ventajas permanentes" />
          <PerkShop meta={meta} setMeta={setMeta} notify={notify} note="Las ventajas se aplican a partir de tu próxima carrera." />
        </div>
      </section>

      <section className="panel">
        <SectionHead label="Retos de la temporada" />
        <div className="challenges">
          {career.challenges.map((ch) => {
            const d = CHALLENGES.find((x) => x.id === ch.id)!;
            const prog = Math.min(ch.target, d.progress(career));
            return (
              <div key={ch.id} className={`goal ${ch.done ? 'done' : ''}`}>
                <div className="goal-top"><span>{d.label(ch.target)}</span><b>{ch.done ? 'Cumplido' : `${prog}/${ch.target}`}</b></div>
                <Meter value={prog} max={ch.target} tone={ch.done ? 'gold' : 'green'} />
                <span className="muted small">Recompensa: {d.reward(career)}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <SectionHead label="Logros" right={<span className="muted small">Se conservan entre carreras</span>} />
        <div className="ach-grid">
          {ACHIEVEMENTS.map((a) => {
            const got = meta.unlocked[a.id];
            const [cur, target] = a.progress(career);
            return (
              <div key={a.id} className={`ach ${got ? 'got' : ''}`}>
                <div className="ach-icon">{got ? <Icon name="trophy" size={20} /> : <Icon name="lock" size={18} />}</div>
                <div className="ach-txt">
                  <b>{a.name}</b>
                  <span>{a.desc}</span>
                  {got ? (
                    <span className="ach-when">Conseguido con {got.club} · T{got.season}</span>
                  ) : (
                    <div className="ach-prog"><Meter value={cur} max={target} tone="green" compact /><span>{cur}/{target}</span></div>
                  )}
                </div>
                <span className="ach-pts">+{a.points}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <SectionHead label="Historial" />
        <table className="tbl">
          <thead><tr><th>Temporada</th><th>Club</th><th className="num">Puesto</th><th>Objetivo</th><th className="num">Premios</th></tr></thead>
          <tbody>
            {career.history.length === 0 && <tr><td colSpan={5} className="muted">Tu primera temporada está en juego.</td></tr>}
            {career.history.map((h) => (
              <tr key={h.season}>
                <td>{seasonLabel(h.year)}</td>
                <td>{h.club ?? clubOf(career, h.clubId ?? career.clubId).name}</td>
                <td className="num"><b>{h.position}º</b></td>
                <td><Tag tone={h.met ? 'pos' : 'neg'}>{objectiveLabel(h.target, h.division ?? 1)} · {h.met ? 'cumplido' : 'fallado'}</Tag></td>
                <td className="num">{((h.prize + h.bonus) / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M€</td>
              </tr>
            ))}
          </tbody>
        </table>
        {meta.careers.length > 0 && (
          <>
            <SectionHead label="Carreras anteriores" />
            <table className="tbl">
              <thead><tr><th>Míster</th><th>Club</th><th className="num">Temporadas</th><th className="num">Mejor puesto</th><th className="num">Títulos</th><th>Final</th></tr></thead>
              <tbody>
                {[...meta.careers].reverse().map((r) => (
                  <tr key={r.id}><td>{r.manager}</td><td>{r.club}</td><td className="num">{r.seasons}</td><td className="num">{r.best ? `${r.best}º${r.bestDiv ? ` · ${DIVISION_NAME[r.bestDiv]}` : ''}` : '—'}</td><td className="num">{r.titles}</td><td className="muted">{r.end}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
