// Tarjeta para compartir: un SVG con datos reales de la temporada o de la carrera, convertido a PNG en el propio navegador.
// No usa servicios externos. Las fuentes web no viajan dentro de una imagen SVG, así que se usan tipografías del sistema.
import { useEffect, useMemo, useState } from 'react';
import type { Career, ClubIdentity, SeasonSummary } from '../game/types';
import { DIVISION_NAME, LEAGUE_NAME } from '../game/data';
import { lcFirst, objectiveLabel, userClub } from '../game/league';
import { seasonHeadline } from '../game/front';
import { bestFinish, careerLength, managerIdentity, seasonsText } from '../game/progression';
import { dailyOutcome, scenarioOf } from '../game/daily';
import { crestGrid } from './art';
import { Icon, seasonLabel } from './kit';

export interface CardData { kicker: string; headline: string; club: ClubIdentity; lines: string[]; footer: string }

const W = 1080, H = 1350;
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!);

/** Corta un texto en líneas de como mucho `max` caracteres, sin partir palabras. */
export function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    if (line && (line + ' ' + w).length > max) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

/** SVG de la tarjeta (1080 × 1350, formato vertical de redes). */
export function cardSvg(d: CardData): string {
  const [ca, cb] = d.club.colors;
  const grid = crestGrid(d.club);
  const px = 14, cx = (W - grid[0].length * px) / 2, cy = 150;
  const crest = grid.flatMap((row, y) => row.map((col, x) => (col ? `<rect x="${cx + x * px}" y="${cy + y * px}" width="${px}" height="${px}" fill="${col}"/>` : ''))).join('');
  const crestH = grid.length * px;
  const head = wrap(d.headline.toUpperCase(), 18).slice(0, 3);
  const headY = cy + crestH + 110;
  const headSvg = head.map((l, i) => `<text x="${W / 2}" y="${headY + i * 104}" text-anchor="middle" font-family="Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif" font-weight="900" font-size="96" fill="#F2C230">${esc(l)}</text>`).join('');
  const linesY = headY + head.length * 104 + 40;
  const body = d.lines.flatMap((l) => wrap(l, 44)).slice(0, 8);
  const bodySvg = body.map((l, i) => `<text x="${W / 2}" y="${linesY + i * 50}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="36" fill="#EFE8D8">${esc(l)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + `<rect width="${W}" height="${H}" fill="#131A16"/>`
    + `<rect x="0" y="0" width="${W}" height="18" fill="${ca}"/><rect x="0" y="18" width="${W}" height="10" fill="${cb}"/>`
    + `<rect x="40" y="60" width="${W - 80}" height="${H - 120}" fill="none" stroke="#EFE8D8" stroke-opacity="0.35" stroke-width="2"/>`
    + `<text x="${W / 2}" y="118" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="28" letter-spacing="4" fill="#A39E93">${esc(d.kicker.toUpperCase())}</text>`
    + crest + headSvg + bodySvg
    + `<line x1="140" y1="${H - 190}" x2="${W - 140}" y2="${H - 190}" stroke="#EFE8D8" stroke-opacity="0.35" stroke-width="2"/>`
    + `<text x="${W / 2}" y="${H - 135}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="34" fill="#EFE8D8">${esc(d.footer)}</text>`
    + `<text x="${W / 2}" y="${H - 88}" text-anchor="middle" font-family="Impact, 'Arial Narrow', sans-serif" font-size="40" letter-spacing="6" fill="#F2C230">MÍSTER</text>`
    + `</svg>`;
}

export function seasonCard(c: Career, s: SeasonSummary): CardData {
  const club = userClub(c);
  const div = (s.division ?? 1) as 1 | 2 | 3;
  const out = dailyOutcome(c), sc = scenarioOf(c);
  return {
    kicker: `${LEAGUE_NAME} · Temporada ${seasonLabel(s.year)}`,
    headline: seasonHeadline(s, club.id),
    club,
    lines: [
      `${club.name}: ${s.position}º en ${DIVISION_NAME[div]} · ${s.points} puntos`,
      `${s.w}V ${s.d}E ${s.l}D · objetivo «${lcFirst(objectiveLabel(s.target, div))}» ${s.met ? 'cumplido' : 'fallado'}`,
      ...(s.cupRuns ?? []).map((r) => `${r.name}: ${r.reached}`),
      s.bestPlayer ? `Jugador decisivo: ${s.bestPlayer.name} (${s.bestPlayer.avg.toFixed(2)} de nota)` : s.topScorer ? `Pichichi: ${s.topScorer.name} (${s.topScorer.goals} goles)` : '',
      sc && out?.done ? `Reto del día: ${sc.title} · ${out.success ? 'superado' : 'no superado'}` : '',
    ].filter(Boolean),
    footer: `${c.manager}, entrenador del ${club.name}`,
  };
}

export function careerCard(c: Career): CardData {
  const club = userClub(c);
  const best = bestFinish(c);
  const { seasons, partialMd } = careerLength(c);
  const id = managerIdentity(c)[0];
  return {
    kicker: `${LEAGUE_NAME} · Fin de carrera`,
    headline: id?.title ?? (c.retired ? `${c.manager} se retira` : `Fin de la era ${c.manager}`),
    club,
    lines: [
      seasonsText(seasons, partialMd) || 'Menos de una jornada',
      `${c.stats.wins}V ${c.stats.draws}E ${c.stats.losses}D · ${c.stats.titles} ${c.stats.titles === 1 ? 'liga' : 'ligas'} · ${c.stats.promotions} ${c.stats.promotions === 1 ? 'ascenso' : 'ascensos'}`,
      best ? `Mejor puesto: ${best.position}º en ${DIVISION_NAME[best.division]}` : '',
      id ? id.why : '',
    ].filter(Boolean),
    footer: `${c.manager} · último banquillo: ${club.name}`,
  };
}

/** PNG a partir del SVG (canvas del propio navegador). */
export function svgToPng(svg: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo crear la imagen'))), 'image/png');
    };
    img.onerror = () => reject(new Error('No se pudo dibujar la tarjeta'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/** Vista previa y acciones: compartir la imagen si el sistema lo permite; si no, guardarla. */
export function ShareCard({ data, file }: { data: CardData; file: string }) {
  const svg = useMemo(() => cardSvg(data), [data]);
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const [canShareFiles, setCanShareFiles] = useState(false);
  useEffect(() => {
    try { setCanShareFiles(!!navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] })); } catch { setCanShareFiles(false); }
  }, []);
  const act = async (mode: 'share' | 'save') => {
    setState('busy');
    try {
      const blob = await svgToPng(svg);
      const name = `${file}.png`;
      if (mode === 'share') {
        await navigator.share({ files: [new File([blob], name, { type: 'image/png' })], title: data.headline });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setState('idle');
    } catch (e) {
      setState((e as Error).name === 'AbortError' ? 'idle' : 'error');
    }
  };
  return (
    <figure className="share-card-img">
      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={`Tarjeta para compartir: ${data.headline}. ${data.lines.join('. ')}`} width={270} height={337} />
      <figcaption>
        {canShareFiles && <button type="button" className="btn btn-primary" disabled={state === 'busy'} onClick={() => act('share')}><Icon name="news" size={14} /> Compartir imagen</button>}
        <button type="button" className="btn btn-ghost" disabled={state === 'busy'} onClick={() => act('save')}><Icon name="arrowDown" size={14} /> Guardar imagen</button>
        {state === 'error' && <span className="small neg" role="status">El navegador no ha dejado crear la imagen. Usa el resumen en texto.</span>}
      </figcaption>
    </figure>
  );
}
