// Mercado de banquillos: el cese no siempre es el final de la carrera.
import type { Career, Division, JobOffer } from './types';
import { DIFFICULTY, boardTrait, clubFinances, roundMoney } from './data';
import { club, divisionClubs, positionOf, table, userClub, userDivision } from './league';
import { clubStrength, autoLineup } from './team';
import { addNews, markSeasonStart } from './common';
import { remember } from './promises';
import { initFacilities, pickIdol } from './club';
import type { Rng } from './rng';

/** Línea de corte de la junta: dificultad y carácter del palco (los impacientes cortan antes). */
export const sackLine = (c: Career) =>
  DIFFICULTY[c.difficulty].sackAt + ({ impaciente: 6, paciente: -6, vendedor: 0, canterano: 0 } as const)[boardTrait(c.clubId)];

/** Objetivo que pondría la junta de un club según su nivel dentro de su división. */
export function targetFor(c: Career, clubId: string): number {
  const d = club(c, clubId).division;
  const rank = divisionClubs(c, d).map((x) => ({ id: x.id, s: clubStrength(x.squad, x.formation) })).sort((a, b) => b.s - a.s).findIndex((x) => x.id === clubId) + 1;
  if (d === 1) return rank === 1 ? 1 : rank <= 3 ? 3 : rank <= 4 ? 4 : rank <= 6 ? 6 : 8;
  return rank === 1 ? 1 : rank <= 2 ? 2 : rank <= 4 ? 4 : rank <= 6 ? 6 : 8;
}

/**
 * Dos clubes en apuros: uno de la zona baja de tu división y otro de la mitad baja de la inferior.
 * Un club que ya te cesó en esta carrera no vuelve a llamarte, salvo que no quede ningún otro candidato.
 */
export function emergencyOffers(c: Career, rng: Rng): JobOffer[] {
  const d = userDivision(c);
  const burned = new Set([c.clubId, ...(c.sackedBy ?? [])]);
  const bottom = (div: Division, from: number) => {
    const ids = table(c, div).slice(from).map((r) => r.clubId).filter((id) => id !== c.clubId);
    const fresh = ids.filter((id) => !burned.has(id));
    return fresh.length ? fresh : ids;
  };
  const near = bottom(d, -4);
  const below = d < 3 ? bottom((d + 1) as Division, 5) : bottom(d, -5);
  const a = rng.pick(near);
  const rest = below.filter((id) => id !== a);
  const b = rest.length ? rng.pick(rest) : undefined;
  return [a, b].filter((id): id is string => !!id).map((clubId) => ({ clubId, kind: 'emergencia', target: 8 }));
}

/** Una oferta tentadora tras una gran temporada: un club de la división de arriba o con más dinero. */
export function meritOffer(c: Career, rng: Rng, nextDivision: Division): JobOffer | undefined {
  const mine = clubFinances(c.clubId).budget;
  const above = nextDivision > 1 ? divisionClubs(c, (nextDivision - 1) as Division).filter((x) => x.id !== c.clubId) : [];
  const richer = c.clubs.filter((x) => x.id !== c.clubId && x.division <= nextDivision && clubFinances(x.id).budget > mine * 1.3);
  const pool = above.length ? above : richer;
  if (!pool.length) return undefined;
  const pick = rng.pick(pool);
  return { clubId: pick.id, kind: 'merito', target: targetFor(c, pick.id) };
}

/**
 * La junta te cesa. Sin prestigio (palabra por debajo de 25, o hundido en el fondo de Tercera sin cartel)
 * la carrera termina; si no, llegan ofertas de emergencia y la carrera sigue en otro banquillo.
 */
export function sack(c: Career, reason: string, rng: Rng) {
  c.events = [];
  const bottomOfTercera = userDivision(c) === 3 && positionOf(c) > table(c).length - 2;
  c.firedReason = reason;
  c.sackedBy = [...new Set([...(c.sackedBy ?? []), c.clubId])];
  const me = userClub(c);
  remember(c, { subjectId: me.id, subjectName: me.name, tone: 'neg', kind: 'club', clubId: me.id, weight: 3,
    text: `El ${me.name} cesó a ${c.manager} ${c.pendingSeason ? `al acabar la temporada ${c.season}` : `en la jornada ${c.md - 1} de la temporada ${c.season}`}.` });
  c.jobOffers = c.credibility < 25 || (bottomOfTercera && c.credibility < 60) ? [] : emergencyOffers(c, rng);
  c.phase = c.jobOffers.length ? 'unemployed' : 'fired';
}

/** Rechazar todas las ofertas: aquí sí termina la carrera, por decisión propia. */
export function retire(career: Career): Career {
  return { ...career, phase: 'fired', jobOffers: [], retired: true };
}

/** Las renovaciones que haría un míster nuevo: los que rinden y no están para retirarse. */
export function autoRenewIds(c: Career): string[] {
  const squad = userClub(c).squad;
  const ref = [...squad].sort((a, b) => b.ovr - a.ovr)[10]?.ovr ?? 60;
  return squad.filter((p) => p.contract <= 1 && p.age <= 31 && p.ovr >= ref - 5).map((p) => p.id);
}

/**
 * El míster se sienta en otro banquillo: caja, junta, afición, estadio e ídolo pasan a ser los del club nuevo.
 * Las promesas pendientes no viajan (eran con otra plantilla); la memoria y la credibilidad, sí.
 */
export function switchClub(c: Career, clubId: string, target: number, midSeason: boolean) {
  const fromClub = userClub(c);
  const from = fromClub.name;
  c.clubId = clubId;
  const cl = userClub(c);
  const fin = clubFinances(clubId);
  c.balance = roundMoney(fin.budget * DIFFICULTY[c.difficulty].budget * (midSeason ? 0.5 : 1));
  c.board = { confidence: 55, target, originalTarget: target };
  c.fans = 60;
  c.lineup = autoLineup(cl.squad, cl.formation);
  c.promises = c.promises.filter((p) => p.status !== 'pending');
  c.offers = [];
  c.events = [];
  c.jobOffers = [];
  c.dilemmas = [];  // los dilemas en reserva se escribieron para el club anterior
  delete c.chats;   // las conversaciones eran con la plantilla anterior (el vínculo se queda en cada jugador)
  delete c.talks;
  delete c.followUps;
  c.facilities = initFacilities(clubId, cl.division);
  c.idolId = pickIdol(cl.squad);
  c.mods = { ...c.mods, loanPerMd: 0, loanLeft: 0, staffCuts: false, sponsorClause: 0, oppBoost: 0, pressBold: false, bonusMult: 1, stadiumNamed: false, cupBonus: 0, marginSeason: undefined };
  delete c.firedReason;
  markSeasonStart(c);
  remember(c, { subjectId: clubId, subjectName: cl.name, tone: 'neu', kind: 'club', clubId, weight: 1,
    text: `${c.manager} llegó al ${cl.name} tras su etapa en el ${fromClub.name}.` });
  addNews(c, 'junta', {
    title: `${c.manager}, nuevo entrenador del ${cl.name}`,
    body: `Tras su salida de ${from}, ${c.manager} se sienta en el banquillo del ${cl.name}. ${fin.story}`,
  }, 'neu');
}
