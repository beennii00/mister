import { useState } from 'react';
import type { Career, NewsKind } from '../game/types';
import { NEWS_LABEL } from './Dashboard';
import { club as clubOf } from '../game/league';
import { AiBadge, PressSeal, Tag, seasonLabel, type AiState } from './kit';

export function News({ career, ai }: { career: Career; ai: AiState }) {
  const [kind, setKind] = useState<NewsKind | 'all'>('all');
  const [open, setOpen] = useState<string | null>(career.news[0]?.id ?? null);
  const kinds = [...new Set(career.news.map((n) => n.kind))];
  const list = career.news.filter((n) => kind === 'all' || n.kind === kind);

  return (
    <div className="page news-page">
      <div className="masthead">
        <span className="masthead-name">El Área</span>
        <span className="muted small">Diario deportivo · Temporada {seasonLabel(career.year)} · Jornada {career.md - 1 || 'previa'}</span>
        <PressSeal ai={ai} />
      </div>
      <div className="chips-row">
        <button className={`chip ${kind === 'all' ? 'on' : ''}`} onClick={() => setKind('all')}>Todo</button>
        {kinds.map((k) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{NEWS_LABEL[k]}</button>)}
      </div>
      <div className="news-list">
        {list.length === 0 && <div className="empty">Sin noticias en esta sección.</div>}
        {list.map((n, i) => {
          const isOpen = open === n.id;
          return (
            <article key={n.id} className={`story ${isOpen ? 'open' : ''} ${i === 0 && kind === 'all' ? 'story-lead' : ''} tone-${n.tone}`}>
              <button className="story-head" onClick={() => setOpen(isOpen ? null : n.id)} aria-expanded={isOpen}>
                <div className="story-meta">
                  <Tag tone={n.tone === 'pos' ? 'pos' : n.tone === 'neg' ? 'neg' : 'neu'}>{NEWS_LABEL[n.kind]}</Tag>
                  <span className="muted small">T{n.season} · J{n.md}</span>
                  <AiBadge ai={n.ai} />
                  {n.clubId && n.clubId !== career.clubId && <span className="news-past">Etapa en el {clubOf(career, n.clubId)?.name ?? n.clubId}</span>}
                </div>
                <h2 className="serif">{n.title}</h2>
              </button>
              {isOpen && (
                <div className="story-body">
                  {n.body.split('\n\n').map((p, j) => <p key={j}>{p}</p>)}
                  {n.quote && <blockquote><p>«{n.quote.text}»</p><cite>{n.quote.by}</cite></blockquote>}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
