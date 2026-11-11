// Más situaciones de temporada (tabla, club, medios y jugadores) e historias con continuación:
// decisiones cuyo efecto llega jornadas después y se cuenta en las noticias.
import type { Career, Fixture, FollowUp, NewsKind, Player, Tone } from './types';
import { roundMoney } from './data';
import { club, nextFixture, positionOf, table, totalMatchdays, userClub } from './league';
import { addNews, board, ensureLineup, fans, finances, fmtMoney, money, moraleAll, moraleOne } from './common';
import { clamp, type Rng } from './rng';
import { type EventDef, abs, findP, needCash, neg, neu, pos, squad, starters, vary } from './eventkit';

/** Dinero proporcional al presupuesto del club, dentro de unos límites. */
const cash = (c: Career, share: number, min: number, max: number) => roundMoney(clamp(finances(c).budget * share, min, max));
const nextLeague = (c: Career): Fixture | undefined => { const f = nextFixture(c); return f && !f.comp ? f : undefined; };
const rivalOf = (c: Career, f: Fixture) => club(c, f.home === c.clubId ? f.away : f.home);
const ptsOf = (c: Career, id: string) => table(c).find((r) => r.clubId === id)?.pts ?? 0;
const fitness = (ps: Player[], d: number) => { for (const p of ps) p.fitness = clamp(p.fitness + d, 30, 100); };
const formUp = (ps: Player[], d: number) => { for (const p of ps) p.form = clamp(p.form + d, 4, 9.5); };
const s = (n: number) => (n === 1 ? '' : 's');
/** Situaciones que solo tienen sentido una vez en toda la carrera. */
const once = (c: Career, id: string, w: number) => (c.eventCount?.[id] ? 0 : w);

/** Jornada absoluta del n-ésimo partido de liga a partir de ahora (se resuelve justo después), sin pasar del final de la temporada. */
const later = (c: Career, n: number) => Math.min(abs(c) + n - 1, c.season * 100 + totalMatchdays(c));
function schedule(c: Career, f: Omit<FollowUp, 'clubId'>) {
  c.followUps = [...(c.followUps ?? []), { ...f, clubId: c.clubId }];
}

export const MORE_DEFS: EventDef[] = [
  // ——— La tabla manda ———
  {
    id: 'duelo_directo', news: 'liga', cooldown: 6,
    weight(c) {
      const f = nextLeague(c);
      return f && c.md >= 6 && Math.abs(positionOf(c, rivalOf(c, f).id) - positionOf(c)) <= 2 ? 0.6 : 0;
    },
    headlines: (c, ev) => { const r = club(c, String(ev.data.opp)).name; return { video: `Semana de pizarra para desactivar al ${r}`, final: `El míster vende el duelo ante el ${r} como una final`, normal: `El míster rebaja la tensión antes del duelo con el ${r}` }; },
    create(c) {
      const f = nextLeague(c)!;
      const opp = rivalOf(c, f);
      const me = positionOf(c), them = positionOf(c, opp.id), gap = Math.abs(ptsOf(c, c.clubId) - ptsOf(c, opp.id));
      return {
        kicker: 'Liga · Duelo directo',
        ...vary(c, 'duelo_directo', [
          { title: `Duelo directo ante el ${opp.name}`, body: `${me}.º contra ${them}.º, separados por ${gap} punto${s(gap)}. La próxima jornada vale doble y en la ciudad no se habla de otra cosa.` },
          { title: `Seis puntos en juego contra el ${opp.name}`, body: `El ${opp.name} es ${them}.º y vosotros ${me}.º, a ${gap} punto${s(gap)}. Ganar es despegarse; perder, verlo pasar por delante.` },
          { title: `El ${opp.name}, el rival que más importa`, body: `Tabla en mano, no hay partido más grande esta semana: ${me}.º contra ${them}.º, a ${gap} punto${s(gap)}. Tu cuerpo técnico pide decidir cómo se prepara.` },
        ]),
        data: { opp: opp.id },
        choices: [
          { id: 'video', label: 'Semana de vídeo y pizarra', desc: 'Estudiáis cada movimiento del rival. Más cabeza, menos piernas.', effects: [pos(`${opp.name} rinde menos (−1)`), neg('Titulares −5 de físico')] },
          { id: 'final', label: 'Venderlo como una final', desc: 'Toda la ciudad empujando. Si sale bien, gloria; si no, el golpe será mayor.', effects: [pos('Vestuario +4'), neu('Ganar: afición +4 · Perder: junta y afición −4')] },
          { id: 'normal', label: 'Un partido más', desc: 'Restar presión: son tres puntos, como todos.', effects: [pos('Junta +2'), neg('Afición −2')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const r = club(c, String(ev.data.opp)).name;
      if (choice === 'video') { c.mods.oppBoost -= 1; fitness(starters(c), -5); return `El equipo se sabe de memoria al ${r}. Llegará con menos chispa, pero sin sorpresas.`; }
      if (choice === 'final') { moraleAll(c, 4); c.mods.pressBold = true; return `La ciudad entera se viste para el partido ante el ${r}. Ya no hay vuelta atrás.`; }
      board(c, 2); fans(c, -2);
      return 'Mensaje de calma. En el palco lo valoran; en la grada esperaban más fuego.';
    },
  },
  {
    id: 'final_temporada', news: 'liga', cooldown: 99,
    weight(c) {
      const left = totalMatchdays(c) - c.md + 1, p = positionOf(c), n = table(c).length;
      return left >= 1 && left <= 4 && (p <= 4 || p >= n - 4) ? 0.9 : 0;
    },
    headlines: () => ({ retiro: 'El equipo se encierra para el tramo final', prima: 'Prima adelantada para la recta final', calma: 'El míster pide normalidad en la recta final' }),
    create(c) {
      const left = totalMatchdays(c) - c.md + 1, top = positionOf(c) <= 4;
      const cost = cash(c, 0.02, 60_000, 700_000);
      const stake = top ? 'en lo más alto' : 'en la zona baja';
      return {
        kicker: 'Liga · Recta final',
        ...vary(c, 'final_temporada', [
          { title: `Quedan ${left} jornada${s(left)}: todo se decide ahora`, body: `El equipo llega al final ${stake} y cada balón pesa. El vestuario mira al banquillo: ¿cómo se afronta el último esfuerzo?` },
          { title: 'La temporada, en un puñado de partidos', body: `Con ${left} jornada${s(left)} por delante y el equipo ${stake}, ya no hay margen. Toca elegir cómo se prepara el sprint.` },
        ]),
        data: { cost, top: top ? 1 : 0 },
        choices: [
          { id: 'retiro', label: 'Concentración cerrada', desc: 'Hotel, móviles fuera y fútbol las 24 horas.', effects: [neg(`−${fmtMoney(cost)}`), pos('Toda la plantilla +6 de físico'), pos('Vestuario +3')] },
          { id: 'prima', label: 'Adelantar una prima', desc: 'Dinero sobre la mesa antes del sprint.', effects: [neg(`−${fmtMoney(cost)}`), pos('Vestuario +7')] },
          { id: 'calma', label: 'Normalidad absoluta', desc: 'Ni concentraciones ni primas: el grupo sabe lo que se juega.', effects: [pos('Junta +2'), neg('Vestuario −1')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice !== 'calma' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      const cost = Number(ev.data.cost);
      if (choice === 'retiro') { money(c, -cost, 'Concentración de final de temporada'); fitness(squad(c), 6); moraleAll(c, 3); return 'Una semana de aislamiento total. El grupo sale de allí como una piña.'; }
      if (choice === 'prima') { money(c, -cost, 'Prima de final de temporada'); moraleAll(c, 7); return 'La prima se reparte en el vestuario. Nadie quiere quedarse sin el resto.'; }
      board(c, 2); moraleAll(c, -1);
      return 'Rutina de siempre. Algún veterano esperaba un gesto.';
    },
  },
  {
    id: 'crisis_resultados', news: 'prensa', cooldown: 10,
    weight: (c) => (c.stats.streak <= -3 ? 0.8 : 0),
    headlines: () => ({ retiro: 'El equipo se encierra para salir de la crisis', cara: 'El míster da la cara ante la afición', senalar: 'El míster señala a sus jugadores', cerrojo: 'El míster echa el cerrojo para frenar la sangría' }),
    create(c) {
      const n = -c.stats.streak, cost = cash(c, 0.01, 40_000, 300_000);
      return {
        kicker: 'Prensa · Crisis',
        ...vary(c, 'crisis_resultados', [
          { title: `${n} derrotas seguidas: el banquillo, en el foco`, body: `La racha es ya de ${n} derrotas y la prensa habla de crisis. En la grada se oyen los primeros pitos y el palco empieza a hacer cuentas.` },
          { title: 'El equipo no levanta cabeza', body: `${n} partidos perdidos de forma consecutiva. Los jugadores salen cabizbajos, los micrófonos buscan culpables y todo el mundo espera tu reacción.` },
          { title: 'Crisis abierta en el club', body: `Tras ${n} derrotas seguidas, las tertulias ya ponen nombre a tu sustituto. Necesitas una respuesta antes del próximo partido.` },
        ]),
        data: { cost },
        choices: [
          { id: 'retiro', label: 'Encerrarse en la ciudad deportiva', desc: 'Tres días de convivencia, lejos de todo.', effects: [neg(`−${fmtMoney(cost)}`), pos('Vestuario +5'), neg('Afición −2: la grada pide la cara')] },
          { id: 'cara', label: 'Dar la cara ante la afición', desc: 'Rueda de prensa abierta, sin escudos: la culpa es tuya.', effects: [pos('Afición +5'), neg('Junta −3')] },
          { id: 'senalar', label: 'Señalar a los jugadores', desc: 'Que se sepa quién sale al campo.', effects: [pos('Junta +3'), neg('Vestuario −6'), pos('El once se pica: mejor forma')] },
          { id: 'cerrojo', label: 'Echar el cerrojo', desc: 'Táctica defensiva hasta que pase la tormenta.', effects: [neu('Táctica → Defensivo'), pos('Junta +1'), neg('Afición −2')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'retiro' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      if (choice === 'retiro') { money(c, -Number(ev.data.cost), 'Concentración de crisis'); moraleAll(c, 5); fans(c, -2); return 'Tres días a puerta cerrada. Se habla claro, se entrena mejor y el grupo sale unido.'; }
      if (choice === 'cara') { fans(c, 5); board(c, -3); return 'La grada agradece que no te escondas. En el palco no gusta tanto que asumas los errores en público.'; }
      if (choice === 'senalar') { board(c, 3); moraleAll(c, -6); formUp(starters(c), 0.3); return 'Tus palabras escuecen. Algunos se pican y prometen respuesta en el campo.'; }
      userClub(c).approach = 'defensivo'; board(c, 1); fans(c, -2);
      return 'Líneas juntas y balón largo. No será bonito, pero hay que dejar de sangrar.';
    },
  },
  {
    id: 'buena_racha', news: 'liga', cooldown: 10,
    weight: (c) => (c.stats.streak >= 4 ? 0.6 : 0),
    headlines: () => ({ ritual: 'Nadie toca nada: los rituales de una racha', celebrar: 'La ciudad se echa a la calle con su equipo', freno: '«No hemos ganado nada»: el míster pisa el freno' }),
    create(c) {
      const n = c.stats.streak, cost = cash(c, 0.005, 20_000, 120_000);
      return {
        kicker: 'Liga · Racha',
        ...vary(c, 'buena_racha', [
          { title: `${n} victorias seguidas: la ciudad se ilusiona`, body: `El equipo encadena ${n} triunfos y en los bares ya se hacen cuentas. Hasta el utillero repite calcetines por superstición.` },
          { title: 'Una racha que nadie quiere romper', body: `${n} victorias consecutivas. El vestuario está lanzado, la prensa se rinde y la grada empieza a soñar en voz alta.` },
        ]),
        data: { cost },
        choices: [
          { id: 'ritual', label: 'Mantener cada ritual', desc: 'Mismo hotel, mismo autobús, misma corbata. Nadie toca nada.', effects: [neg(`−${fmtMoney(cost)}`), pos('Vestuario +3')] },
          { id: 'celebrar', label: 'Dejar que la ciudad lo celebre', desc: 'Firmas, actos y visitas: el equipo es de todos.', effects: [pos('Afición +5'), neg('Titulares −4 de físico')] },
          { id: 'freno', label: 'Pisar el freno en público', desc: '«No hemos ganado nada.»', effects: [pos('Junta +3'), neg('Afición −2')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      if (choice === 'ritual') { money(c, -Number(ev.data.cost), 'Hotel de la racha'); moraleAll(c, 3); return 'Mismo hotel, misma habitación, mismo menú. El vestuario se ríe, pero nadie se atreve a cambiar nada.'; }
      if (choice === 'celebrar') { fans(c, 5); fitness(starters(c), -4); return 'La ciudad se vuelca: firmas, fotos y actos. Las piernas lo notarán.'; }
      board(c, 3); fans(c, -2);
      return 'Discurso de contención. El palco respira; la grada quería soñar un poco más.';
    },
  },

  // ——— El club y su gente ———
  {
    id: 'aniversario', news: 'junta', cooldown: 99,
    weight: (c) => (c.md >= 3 && c.md <= 15 ? once(c, 'aniversario', 0.3) : 0),
    headlines: (_c, ev) => ({ camiseta: `Camiseta retro para los ${ev.data.years} años del club`, leyendas: `Las leyendas vuelven a casa en el ${ev.data.years} aniversario`, sobrio: `Un aniversario sobrio: ${ev.data.years} años de historia` }),
    create(c, rng) {
      const years = rng.pick([75, 90, 100, 110, 125]);
      const income = cash(c, 0.03, 80_000, 1_500_000), cost = cash(c, 0.015, 40_000, 600_000);
      return {
        kicker: 'Club · Aniversario',
        ...vary(c, 'aniversario', [
          { title: `El club cumple ${years} años`, body: `El ${club(c, c.clubId).name} celebra ${years} años de historia y el presidente quiere que se note. Te pide opinión: el equipo será la cara del aniversario.` },
          { title: `${years} años de historia y una fiesta por preparar`, body: `Se cumplen ${years} años de la fundación del club. El presidente tiene ideas, la peña tiene otras y todos esperan saber qué piensa el míster.` },
        ]),
        data: { years, income, cost },
        choices: [
          { id: 'camiseta', label: 'Camiseta retro conmemorativa', desc: 'Una edición limitada con el diseño fundacional.', effects: [pos(fmtMoney(income, true)), pos('Afición +2')] },
          { id: 'leyendas', label: 'Homenaje a las leyendas', desc: 'Antiguos ídolos en el césped antes del partido.', effects: [neg(`−${fmtMoney(cost)}`), pos('Afición +6 · Vestuario +2')] },
          { id: 'sobrio', label: 'Un acto sencillo', desc: 'Misa, ofrenda floral y a entrenar.', effects: [pos('Junta +2')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'leyendas' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      if (choice === 'camiseta') { money(c, Number(ev.data.income), 'Camiseta del aniversario'); fans(c, 2); return 'La camiseta se agota en dos días. Hay colas en la tienda del club.'; }
      if (choice === 'leyendas') { money(c, -Number(ev.data.cost), 'Homenaje a las leyendas'); fans(c, 6); moraleAll(c, 2); return 'Los viejos ídolos saltan al césped entre lágrimas. Tus jugadores toman nota de lo que significa esta camiseta.'; }
      board(c, 2);
      return 'Un acto discreto y emotivo. En el palco valoran la austeridad.';
    },
  },
  {
    id: 'obras_retraso', news: 'finanzas', cooldown: 99,
    weight: (c) => (c.facilities.project && c.facilities.project.doneAt - abs(c) >= 2 ? 0.7 : 0),
    headlines: () => ({ pagar: 'El club paga horas extra para acabar las obras a tiempo', aceptar: 'Las obras del club se retrasan', presionar: 'El club aprieta a la constructora' }),
    create(c) {
      const cost = cash(c, 0.025, 60_000, 900_000);
      return {
        kicker: 'Club · Obras',
        ...vary(c, 'obras_retraso', [
          { title: 'La constructora avisa de un retraso', body: 'Falta material y sobran excusas: la constructora dice que las obras no llegarán a la fecha prevista. Pide dinero para meter turnos extra.' },
          { title: 'Las obras se atascan', body: 'Un problema con los permisos y un proveedor que no entrega: el jefe de obra ya habla de semanas de retraso, salvo que se paguen horas extra.' },
        ]),
        data: { cost },
        choices: [
          { id: 'pagar', label: 'Pagar horas extra', desc: 'Se termina en la fecha prevista.', effects: [neg(`−${fmtMoney(cost)}`), pos('Sin retraso')] },
          { id: 'aceptar', label: 'Aceptar el retraso', desc: 'Sin gastar un euro más.', effects: [neg('+3 jornadas de obra'), neg('Junta −2')] },
          { id: 'presionar', label: 'Apretar a la constructora', desc: 'Amenazar con penalizaciones. Puede funcionar… o enquistarse.', effects: [neu('60%: se cumple el plazo (Junta +1)'), neg('40%: +5 jornadas y Junta −2')] },
        ],
      };
    },
    check: (c, ev, choice) => (!c.facilities.project ? 'Las obras ya han terminado' : choice === 'pagar' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice, rng) {
      const p = c.facilities.project;
      if (!p) return 'Las obras ya han terminado.';
      if (choice === 'pagar') { money(c, -Number(ev.data.cost), 'Horas extra en las obras'); return 'Turnos de noche y fines de semana: la obra llegará a tiempo.'; }
      if (choice === 'aceptar') { p.doneAt += 3; board(c, -2); return 'Tres jornadas más de andamios. En el palco nadie sonríe.'; }
      if (rng.chance(0.6)) { board(c, 1); return 'La amenaza surte efecto: la constructora recupera el ritmo.'; }
      p.doneAt += 5; board(c, -2);
      return 'La constructora se ofende y la obra se enquista: cinco jornadas más.';
    },
  },
  {
    id: 'viaje_accidentado', news: 'vestuario', cooldown: 10,
    weight: (c) => { const f = nextLeague(c); return f && f.away === c.clubId && c.md >= 2 ? 0.35 : 0; },
    headlines: (c, ev) => { const r = club(c, String(ev.data.opp)).name; return { charter: `Avión privado para llegar a tiempo ante el ${r}`, carretera: `Paliza de carretera antes de jugar ante el ${r}`, madrugon: `Madrugón para llegar al partido ante el ${r}` }; },
    create(c) {
      const f = nextLeague(c)!, opp = rivalOf(c, f), cost = cash(c, 0.012, 40_000, 400_000);
      return {
        kicker: 'Vestuario · Viaje',
        ...vary(c, 'viaje_accidentado', [
          { title: 'Vuelo cancelado camino de ' + opp.city, body: `La niebla cierra el aeropuerto y el vuelo hacia ${opp.city} no sale. El partido ante el ${opp.name} no se mueve y hay que llegar como sea.` },
          { title: 'El autobús del equipo se avería', body: `A mitad de camino hacia ${opp.city}, el autobús dice basta. Faltan horas para el partido ante el ${opp.name} y el delegado pide una decisión.` },
          { title: 'Huelga de transporte antes del viaje', body: `Una huelga deja al equipo sin billetes para ir a ${opp.city}. El partido ante el ${opp.name} sigue en pie y el reloj corre.` },
        ]),
        data: { opp: opp.id, cost },
        choices: [
          { id: 'charter', label: 'Fletar un avión privado', desc: 'Caro, pero el equipo llega descansado.', effects: [neg(`−${fmtMoney(cost)}`), pos('Vestuario +1')] },
          { id: 'carretera', label: 'Ir por carretera', desc: 'Horas de autobús y piernas cargadas.', effects: [neg('Titulares −8 de físico')] },
          { id: 'madrugon', label: 'Salir de madrugada', desc: 'Menos kilómetros encima, peor humor.', effects: [neg('Titulares −4 de físico'), neg('Vestuario −2')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'charter' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      if (choice === 'charter') { money(c, -Number(ev.data.cost), 'Vuelo chárter'); moraleAll(c, 1); return 'El chárter aterriza a tiempo. Nadie notará el contratiempo.'; }
      if (choice === 'carretera') { fitness(starters(c), -8); return 'Ocho horas de autobús. El equipo llega con las piernas de madera.'; }
      fitness(starters(c), -4); moraleAll(c, -2);
      return 'Diana a las cinco de la mañana. Llegan a tiempo, pero sin ganas de bromas.';
    },
  },
  {
    id: 'pena_desplazamiento', news: 'prensa', cooldown: 12,
    weight: (c) => { const f = nextLeague(c); return f && f.away === c.clubId && c.md >= 3 ? 0.3 : 0; },
    headlines: (c, ev) => { const r = club(c, String(ev.data.opp)).name; return { pagar: `El club fleta autobuses para la afición en ${r}`, mitad: `El club ayuda a viajar a su afición`, no: 'El club no pagará el viaje de la peña' }; },
    create(c) {
      const f = nextLeague(c)!, opp = rivalOf(c, f), cost = cash(c, 0.01, 25_000, 300_000);
      return {
        kicker: 'Afición · Desplazamiento',
        ...vary(c, 'pena_desplazamiento', [
          { title: `La peña quiere teñir ${opp.city} de tus colores`, body: `La peña principal organiza una marea de aficionados para el partido ante el ${opp.name}, pero no llega a pagar los autobuses. Piden ayuda al club: ${fmtMoney(cost)}.` },
          { title: 'Mil aficionados, si el club pone los autobuses', body: `Para el partido en ${opp.city}, la grada promete un desplazamiento histórico. Solo falta que el club cubra el transporte: ${fmtMoney(cost)}.` },
        ]),
        data: { opp: opp.id, cost },
        choices: [
          { id: 'pagar', label: 'Pagar los autobuses', desc: 'Que se oiga a los tuyos fuera de casa.', effects: [neg(`−${fmtMoney(cost)}`), pos('Afición +6 · Vestuario +2')] },
          { id: 'mitad', label: 'Pagar la mitad', desc: 'Un gesto, sin tirar la casa por la ventana.', effects: [neg(`−${fmtMoney(cost / 2)}`), pos('Afición +3')] },
          { id: 'no', label: 'No hay dinero para eso', desc: 'El club no está para gastos extra.', effects: [neg('Afición −3'), pos('Junta +1')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'pagar' ? needCash(c, Number(ev.data.cost)) : choice === 'mitad' ? needCash(c, Number(ev.data.cost) / 2) : null),
    resolve(c, ev, choice) {
      const r = club(c, String(ev.data.opp)).name, cost = Number(ev.data.cost);
      if (choice === 'pagar') { money(c, -cost, 'Autobuses para la afición'); fans(c, 6); moraleAll(c, 2); return `Media grada del ${r} será tuya. Los jugadores lo saben.`; }
      if (choice === 'mitad') { money(c, -roundMoney(cost / 2), 'Ayuda al desplazamiento'); fans(c, 3); return 'Viajan menos de los previstos, pero viajan. La peña agradece el gesto.'; }
      fans(c, -3); board(c, 1);
      return 'La peña se queda en casa y lo cuenta en las redes.';
    },
  },
  {
    id: 'temporal', news: 'finanzas', cooldown: 99,
    weight: (c) => { const f = nextLeague(c); return f && f.home === c.clubId && c.md >= 2 ? 0.25 : 0; },
    headlines: () => ({ reparar: 'Reparaciones urgentes tras el temporal', voluntarios: 'La afición limpia su estadio tras el temporal', jugar: 'El equipo entrena en un césped dañado por el temporal' }),
    create(c) {
      const cost = cash(c, 0.015, 40_000, 500_000);
      return {
        kicker: 'Club · Temporal',
        ...vary(c, 'temporal', [
          { title: 'Un temporal castiga el estadio', body: 'Viento y lluvia toda la noche: parte de la cubierta en el suelo y el césped encharcado. El próximo partido es en casa.' },
          { title: 'La tormenta deja el campo hecho un barrizal', body: 'Una tromba de agua inunda el césped y arranca varios paneles de la grada. Quedan días para recibir al próximo rival.' },
        ]),
        data: { cost },
        choices: [
          { id: 'reparar', label: 'Reparación urgente', desc: 'Empresas de fuera trabajando día y noche.', effects: [neg(`−${fmtMoney(cost)}`), pos('Todo listo a tiempo')] },
          { id: 'voluntarios', label: 'Pedir ayuda a la afición', desc: 'Cientos de voluntarios con palas y cepillos.', effects: [neg(`−${fmtMoney(cost * 0.3)}`), pos('Afición +5')] },
          { id: 'jugar', label: 'Apañarse como se pueda', desc: 'Entrenar en el barro y rezar.', effects: [neg('25%: un titular se lesiona'), neg('Afición −2')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'reparar' ? needCash(c, Number(ev.data.cost)) : choice === 'voluntarios' ? needCash(c, Number(ev.data.cost) * 0.3) : null),
    resolve(c, ev, choice, rng) {
      const cost = Number(ev.data.cost);
      if (choice === 'reparar') { money(c, -cost, 'Reparaciones del temporal'); return 'Grúas, lonas y césped nuevo: el estadio estará listo.'; }
      if (choice === 'voluntarios') { money(c, -roundMoney(cost * 0.3), 'Material para los voluntarios'); fans(c, 5); return 'Cientos de aficionados con palas y cepillos. La imagen da la vuelta al país.'; }
      fans(c, -2);
      const xi = starters(c);
      if (xi.length && rng.chance(0.25)) { const p = rng.pick(xi); p.out = { kind: 'lesion', matches: 2 }; ensureLineup(c); return `El barro se cobra su precio: ${p.name} se lesiona en el último entrenamiento.`; }
      return 'Se entrena como se puede. Nadie se lesiona, de milagro.';
    },
  },
  {
    id: 'beneficencia', news: 'prensa', cooldown: 12,
    weight: (c) => (c.md >= 2 ? 0.35 : 0),
    headlines: () => ({ visita: 'La plantilla al completo, en una visita solidaria', donar: 'Donación del club a una causa solidaria', excusa: 'El club declina una invitación solidaria' }),
    create(c) {
      const cost = cash(c, 0.008, 20_000, 250_000);
      return {
        kicker: 'Club · Solidaridad',
        ...vary(c, 'beneficencia', [
          { title: 'El hospital infantil pide una visita', body: 'La planta de pediatría del hospital de la ciudad invita a la plantilla a pasar una tarde con los niños. Coincide con el día de descanso.' },
          { title: 'Un banco de alimentos pide ayuda al club', body: 'La campaña de recogida no llega a su objetivo y los organizadores piden al club que se implique. La ciudad está mirando.' },
          { title: 'Partido benéfico en el barrio', body: 'Una asociación vecinal organiza un partido benéfico y quiere que el primer equipo participe. Sería en la semana de competición.' },
        ]),
        data: { cost },
        choices: [
          { id: 'visita', label: 'Ir con toda la plantilla', desc: 'Sin excusas: el equipo se debe a su ciudad.', effects: [pos('Afición +4 · Vestuario +3'), neg('Titulares −3 de físico')] },
          { id: 'donar', label: 'Hacer una donación', desc: 'El club pone el dinero; los jugadores, el descanso.', effects: [neg(`−${fmtMoney(cost)}`), pos('Afición +3 · Junta +2')] },
          { id: 'excusa', label: 'Excusarse: el calendario aprieta', desc: 'Hay un partido que preparar.', effects: [neg('Afición −3'), neg('Junta −1')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'donar' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      if (choice === 'visita') { fans(c, 4); moraleAll(c, 3); fitness(starters(c), -3); return 'Una tarde que nadie en el vestuario olvidará. Las fotos recorren la ciudad.'; }
      if (choice === 'donar') { money(c, -Number(ev.data.cost), 'Donación solidaria'); fans(c, 3); board(c, 2); return 'La donación llega a tiempo. La ciudad lo agradece.'; }
      fans(c, -3); board(c, -1);
      return 'La negativa no sienta bien. Las redes no perdonan.';
    },
  },

  // ——— Medios ———
  {
    id: 'entrevista_radio', news: 'prensa', cooldown: 10,
    weight: (c) => (c.md >= 3 && starters(c).length ? 0.4 : 0),
    headlines: (_c, _ev, who) => ({ elogiar: `El míster corona a ${who} en la radio`, grupo: 'El míster defiende al grupo: nadie es más que nadie', exigir: `El míster le exige más a ${who} en antena` }),
    create(c) {
      const star = [...starters(c)].sort((a, b) => b.ovr - a.ovr)[0];
      return {
        kicker: 'Prensa · Radio', playerId: star.id,
        ...vary(c, 'entrevista_radio', [
          { title: 'La pregunta incómoda de la radio', body: `En directo, en el programa más escuchado de la noche: «¿Es ${star.name} el mejor jugador de su plantilla?». El vestuario escucha.` },
          { title: `En antena, todo gira sobre ${star.name}`, body: `El locutor estrella no suelta el tema: quiere saber si ${star.name} es intocable. La respuesta se oirá en todo el vestuario.` },
        ]),
        data: { pers: star.personality },
        choices: [
          { id: 'elogiar', label: `«${star.name} es el mejor»`, desc: 'Le das el foco que pide.', effects: [pos(`Moral de ${star.name} +10`), neg('Vestuario −2')] },
          { id: 'grupo', label: '«Aquí no hay estrellas»', desc: 'El grupo por encima de todo.', effects: [pos('Vestuario +3'), neg(`Moral de ${star.name} −4`)] },
          { id: 'exigir', label: 'Exigirle más en público', desc: 'Puede picarle… o hundirle.', effects: [neg(`Moral de ${star.name} −8`), neu('Si es profesional o líder, se pica y mejora')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'elogiar') { moraleAll(c, -2); moraleOne(p, 12); return `${p.name} lo escucha en el coche y sonríe. Algún compañero, no tanto.`; }
      if (choice === 'grupo') { moraleAll(c, 3); moraleOne(p, -4); return `El vestuario aplaude la respuesta. ${p.name} esperaba otra cosa.`; }
      moraleOne(p, -8);
      if (p.personality === 'profesional' || p.personality === 'lider') { formUp([p], 0.4); return `${p.name} recoge el guante: al día siguiente es el primero en llegar.`; }
      return `${p.name} no lo encaja bien. Se le ve tocado en el entrenamiento.`;
    },
  },
  {
    id: 'documental', news: 'finanzas', cooldown: 99,
    weight: (c) => (c.md >= 4 ? once(c, 'documental', 0.3) : 0),
    headlines: () => ({ aceptar: 'Una plataforma rodará la temporada del club', condiciones: 'Documental sobre el club, con el vestuario vetado', rechazar: 'El míster cierra la puerta a las cámaras' }),
    create(c) {
      const income = cash(c, 0.05, 120_000, 2_500_000);
      return {
        kicker: 'Club · Documental',
        ...vary(c, 'documental', [
          { title: 'Una plataforma quiere grabar la temporada', body: `Una plataforma de vídeo ofrece ${fmtMoney(income)} por rodar una serie documental: entrenamientos, viajes… y el vestuario.` },
          { title: 'Cámaras en el vestuario', body: `Una productora quiere contar vuestra temporada en una serie. Pagan ${fmtMoney(income)} y piden acceso total, también a tus charlas.` },
        ]),
        data: { income },
        choices: [
          { id: 'aceptar', label: 'Acceso total', desc: 'Más dinero, más fama y cámaras en todas partes.', effects: [pos(fmtMoney(income, true)), pos('Afición +4'), neg('Vestuario −3')] },
          { id: 'condiciones', label: 'Aceptar sin vestuario', desc: 'Pagan la mitad, pero hay espacios sagrados.', effects: [pos(fmtMoney(income / 2, true)), pos('Afición +2')] },
          { id: 'rechazar', label: 'Rechazarlo', desc: 'Lo que pasa dentro, se queda dentro.', effects: [pos('Vestuario +2'), neg('Junta −1')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const income = Number(ev.data.income);
      if (choice === 'aceptar') { money(c, income, 'Derechos del documental'); fans(c, 4); moraleAll(c, -3); return 'Las cámaras llegan el lunes. Algunos jugadores se peinan más que nunca; otros no soportan el foco.'; }
      if (choice === 'condiciones') { money(c, roundMoney(income / 2), 'Derechos del documental'); fans(c, 2); return 'Habrá serie, pero el vestuario sigue siendo vuestro.'; }
      moraleAll(c, 2); board(c, -1);
      return 'El vestuario agradece la intimidad. En el palco echan cuentas de lo que se pierde.';
    },
  },
  {
    id: 'jugador_redes', news: 'vestuario', cooldown: 8,
    weight: (c) => (c.md >= 2 && squad(c).some((p) => !p.out && ['showman', 'temperamental', 'ambicioso'].includes(p.personality)) ? 0.45 : 0),
    headlines: (_c, _ev, who) => ({ multa: `Multa para ${who} por su mensaje en redes`, defender: `El míster defiende a ${who} tras la polémica`, borrar: `${who} borra el mensaje y pide perdón` }),
    create(c, rng) {
      const p = rng.pick(squad(c).filter((x) => !x.out && ['showman', 'temperamental', 'ambicioso'].includes(x.personality)));
      const fine = roundMoney(Math.max(15_000, p.wage * 0.05));
      const topic = rng.pick([
        { title: `${p.name} se burla del próximo rival`, body: `Un vídeo de ${p.name} imitando a un jugador del próximo rival corre por las redes. Al otro lado ya lo han visto.` },
        { title: `${p.name} carga contra el árbitro en redes`, body: `«Siempre contra nosotros»: el mensaje de ${p.name} tras el último partido suma miles de reacciones. El comité de competición toma nota.` },
        { title: `El mensaje de ${p.name} que nadie entiende`, body: `Un enigmático «Hay cosas que cambiar» en las redes de ${p.name}. La prensa ya habla de malestar y de un posible adiós.` },
      ]);
      return { kicker: 'Vestuario · Redes', playerId: p.id, ...topic, data: { fine },
        choices: [
          { id: 'multa', label: 'Multarle', desc: 'Normas internas: lo que se publica, se paga.', effects: [pos(fmtMoney(fine, true)), neg('Su moral −6'), pos('Junta +2')] },
          { id: 'defender', label: 'Defenderle en público', desc: '«Es joven y tiene carácter. Le queremos así.»', effects: [pos('Su moral +6 · Afición +2'), neg('Junta −3')] },
          { id: 'borrar', label: 'Que lo borre y pida perdón', desc: 'Sin multa, pero con una disculpa pública.', effects: [neg('Su moral −3'), pos('Afición +1')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'multa') { money(c, Number(ev.data.fine), `Multa a ${p.name}`); moraleOne(p, -6); board(c, 2); return `${p.name} paga y cierra sus redes una temporada. O eso dice.`; }
      if (choice === 'defender') { moraleOne(p, 6); fans(c, 2); board(c, -3); return `${p.name} se siente respaldado. En el palco creen que le das demasiada cuerda.`; }
      moraleOne(p, -3); fans(c, 1);
      return `Mensaje borrado y disculpa en la web del club. ${p.name} lo hace con la boca pequeña.`;
    },
  },
  {
    id: 'chivato_rival', news: 'prensa', cooldown: 99,
    weight: (c) => (nextLeague(c) && c.md >= 3 ? 0.3 : 0),
    headlines: (c, ev) => { const r = club(c, String(ev.data.opp)).name; return { escuchar: `El míster recibe los secretos del ${r}`, echar: 'El míster echa a un chivato de su despacho', avisar: `El míster avisa al ${r} de una fuga de información` }; },
    create(c) {
      const opp = rivalOf(c, nextLeague(c)!);
      return {
        kicker: 'Prensa · Juego sucio',
        ...vary(c, 'chivato_rival', [
          { title: `Un exempleado del ${opp.name} llama a tu puerta`, body: `Un analista despedido por el ${opp.name} ofrece su dossier: jugadas ensayadas, lesiones ocultas y la alineación del domingo. No pide dinero; quiere venganza.` },
          { title: `Los secretos del ${opp.name}, sobre tu mesa`, body: `Alguien que trabajó en el ${opp.name} hasta la semana pasada te ofrece sus informes tácticos. Gratis. Solo quiere que pierdan.` },
        ]),
        data: { opp: opp.id },
        choices: [
          { id: 'escuchar', label: 'Escucharle', desc: 'La información es poder… si no se sabe.', effects: [pos(`${opp.name} rinde menos (−2)`), neg('30%: se acaba sabiendo (Junta −5, Afición −3)')] },
          { id: 'echar', label: 'Echarle del despacho', desc: 'Así no se gana.', effects: [pos('Junta +2')] },
          { id: 'avisar', label: `Avisar al ${opp.name}`, desc: 'Juego limpio, aunque te cueste ventaja.', effects: [pos('Junta +3 · Afición +2'), neg('Vestuario −1')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const r = club(c, String(ev.data.opp)).name;
      if (choice === 'escuchar') {
        c.mods.oppBoost -= 2;
        schedule(c, { def: 'chivato_rival', choice, at: later(c, 1), data: { opp: String(ev.data.opp) } });
        return `Te sabes cada movimiento del ${r}. Ahora toca que nadie se entere.`;
      }
      if (choice === 'echar') { board(c, 2); return 'Le acompañas a la puerta. Hay cosas que no se hacen.'; }
      board(c, 3); fans(c, 2); moraleAll(c, -1);
      return `En el ${r} no salen de su asombro. Tu gesto abre los informativos.`;
    },
  },

  // ——— Jugadores ———
  {
    id: 'renovacion_veterano', news: 'vestuario', cooldown: 10,
    weight: (c) => (c.md >= 4 && squad(c).some((p) => p.age >= 31 && p.contract <= 1 && c.lineup.includes(p.id)) ? 0.4 : 0),
    headlines: (_c, _ev, who) => ({ renovar: `${who} renueva por dos temporadas`, un_ano: `${who} sigue un año más, cobrando menos`, esperar: `La renovación de ${who}, aplazada hasta el verano` }),
    create(c) {
      const p = squad(c).filter((x) => x.age >= 31 && x.contract <= 1 && c.lineup.includes(x.id)).sort((a, b) => b.ovr - a.ovr)[0];
      return {
        kicker: 'Vestuario · Contrato', playerId: p.id,
        ...vary(c, 'renovacion_veterano', [
          { title: `${p.name} quiere saber si cuentas con él`, body: `A sus ${p.age} años y con el contrato terminando, ${p.name} pide una reunión. No quiere enterarse por la prensa de que no sigue.` },
          { title: `${p.name}, en el aire`, body: `${p.name} (${p.age} años) acaba contrato y el vestuario está pendiente: es de los que marcan el tono. Quiere una respuesta antes de que acabe el curso.` },
        ]),
        data: { wage: p.wage },
        choices: [
          { id: 'renovar', label: 'Dos años más', desc: 'Mismo sueldo y un mensaje de confianza.', effects: [pos('Contrato +2 temporadas'), pos('Su moral +10')] },
          { id: 'un_ano', label: 'Un año más con rebaja', desc: 'Sigue, pero cobrando menos.', effects: [pos('Contrato +1 temporada'), pos(`Salario → ${fmtMoney(roundMoney(p.wage * 0.85))}/año`), neg('Su moral −2')] },
          { id: 'esperar', label: 'Hablarlo en verano', desc: 'Ahora toca competir.', effects: [neg('Su moral −8')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'renovar') { p.contract += 2; moraleOne(p, 10); return `${p.name} firma y abraza a medio vestuario.`; }
      if (choice === 'un_ano') { p.contract += 1; p.wage = roundMoney(p.wage * 0.85); moraleOne(p, -2); return `${p.name} acepta. No era lo que esperaba, pero sigue.`; }
      moraleOne(p, -8);
      return `${p.name} sale del despacho serio. «Yo ya sé lo que significa “en verano”.»`;
    },
  },
  {
    id: 'veterano_mentor', news: 'cantera', cooldown: 12,
    weight: (c) => (c.md >= 3 && mentorPair(c) ? 0.35 : 0),
    headlines: (_c, ev) => ({ aceptar: `${ev.data.vet} apadrina a ${ev.data.kid}`, especialista: `Un especialista para pulir a ${ev.data.kid}`, no: `${ev.data.vet} se queda sin pupilo` }),
    create(c) {
      const [vet, kid] = mentorPair(c)!;
      const cost = cash(c, 0.01, 30_000, 350_000);
      return {
        kicker: 'Cantera · Mentor', playerId: vet.id,
        ...vary(c, 'veterano_mentor', [
          { title: `${vet.name} quiere apadrinar a ${kid.name}`, body: `${vet.name}, ${vet.age} años y mil batallas, se ofrece a tutelar a ${kid.name} (${kid.age}): entrenos extra, vídeo y consejos fuera del campo.` },
          { title: `Un maestro para ${kid.name}`, body: `${vet.name} ve en ${kid.name} a sí mismo de joven y pide encargarse de él. Exige horas extra para ambos.` },
        ]),
        data: { vetId: vet.id, kidId: kid.id, vet: vet.name, kid: kid.name, cost },
        choices: [
          { id: 'aceptar', label: 'Dejar que lo apadrine', desc: 'Los resultados se verán en unas semanas.', effects: [pos(`Moral de ambos +5`), neu(`En 4 jornadas: ${kid.name} puede crecer`)] },
          { id: 'especialista', label: 'Mejor un especialista', desc: 'Un técnico contratado para el chaval. Rápido y sin sentimentalismos.', effects: [neg(`−${fmtMoney(cost)}`), pos(`${kid.name} +1 de media`), neg(`${vet.name} −4 de moral`)] },
          { id: 'no', label: 'Cada uno a lo suyo', desc: 'El veterano, a competir; el joven, a su ritmo.', effects: [neg(`${vet.name} −6 de moral`)] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'especialista' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      const vet = findP(c, ev.data.vetId), kid = findP(c, ev.data.kidId);
      if (!vet || !kid) return 'Uno de los dos ya no está en el club.';
      if (choice === 'aceptar') {
        moraleOne(vet, 5); moraleOne(kid, 5);
        schedule(c, { def: 'veterano_mentor', choice, at: later(c, 4), playerId: kid.id, data: { vetId: vet.id } });
        return `${vet.name} y ${kid.name}, los últimos en irse cada día.`;
      }
      if (choice === 'especialista') { money(c, -Number(ev.data.cost), `Especialista para ${kid.name}`); kid.ovr = Math.min(kid.pot, kid.ovr + 1); moraleOne(vet, -4); return `${kid.name} progresa. ${vet.name} se siente apartado.`; }
      moraleOne(vet, -6);
      return `${vet.name} asiente sin decir nada. Esperaba otra respuesta.`;
    },
  },
  {
    id: 'problemas_personales', news: 'vestuario', cooldown: 12,
    weight: (c) => (c.md >= 3 && starters(c).length ? 0.35 : 0),
    headlines: (_c, _ev, who) => ({ permiso: `${who}, con permiso por motivos personales`, centrarse: `${who} seguirá jugando pese a sus problemas personales`, psicologo: `El club pone ayuda profesional a disposición de ${who}` }),
    create(c, rng) {
      const p = rng.pick(starters(c));
      const cost = cash(c, 0.005, 15_000, 120_000);
      return {
        kicker: 'Vestuario · Asunto personal', playerId: p.id,
        ...vary(c, 'problemas_personales', [
          { title: `${p.name} pasa por un mal momento`, body: `Un problema familiar tiene a ${p.name} con la cabeza en otra parte. Llega tarde, no duerme y en el campo se le nota. Te pide hablar.` },
          { title: `${p.name}, con la cabeza lejos del fútbol`, body: `El cuerpo técnico te avisa: ${p.name} atraviesa un asunto personal delicado. Él no quiere fallarte, pero no está bien.` },
        ]),
        data: { cost },
        choices: [
          { id: 'permiso', label: 'Darle permiso', desc: 'Dos partidos fuera para arreglar lo suyo.', effects: [neg('Fuera 2 partidos'), neu('Volverá con otra cara')] },
          { id: 'centrarse', label: 'Pedirle que se centre', desc: 'El fútbol puede ser una vía de escape… o no.', effects: [neg('Su moral −4'), neu('En 3 jornadas: se recompone o se hunde')] },
          { id: 'psicologo', label: 'Ponerle ayuda profesional', desc: 'Un psicólogo del club, a su disposición.', effects: [neg(`−${fmtMoney(cost)}`), pos('Su moral +4'), pos('Mejora en unas semanas')] },
        ],
      };
    },
    check: (c, ev, choice) => (choice === 'psicologo' ? needCash(c, Number(ev.data.cost)) : null),
    resolve(c, ev, choice) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'permiso') {
        p.out = { kind: 'permiso', matches: 2 }; ensureLineup(c);
        schedule(c, { def: 'problemas_personales', choice, at: later(c, 2), playerId: p.id, data: {} });
        return `${p.name} se va a casa unos días. Te da las gracias con un abrazo.`;
      }
      if (choice === 'centrarse') {
        moraleOne(p, -4);
        schedule(c, { def: 'problemas_personales', choice, at: later(c, 3), playerId: p.id, data: {} });
        return `${p.name} asiente. Seguirá entrenando, aunque cuesta saber cómo está.`;
      }
      money(c, -Number(ev.data.cost), `Apoyo psicológico a ${p.name}`); moraleOne(p, 4);
      schedule(c, { def: 'problemas_personales', choice, at: later(c, 3), playerId: p.id, data: {} });
      return `${p.name} empieza las sesiones esta misma semana.`;
    },
  },
  {
    id: 'convocatoria', news: 'cantera', cooldown: 99,
    weight: (c) => (c.md >= 3 && callUp(c) ? 0.35 : 0),
    headlines: (_c, _ev, who) => ({ liberar: `${who}, convocado con la selección sub-21`, retener: `El club retiene a ${who} y no acudirá con la sub-21`, pactar: `${who} jugará con la sub-21 y volverá antes` }),
    create(c) {
      const p = callUp(c)!;
      return {
        kicker: 'Cantera · Selección', playerId: p.id,
        ...vary(c, 'convocatoria', [
          { title: `La sub-21 llama a ${p.name}`, body: `El seleccionador quiere a ${p.name} para un torneo internacional. Se perdería dos partidos de liga. No es fecha FIFA: el club puede negarse.` },
          { title: `${p.name}, en la lista de la selección`, body: `${p.name} (${p.age} años) aparece en la convocatoria de la sub-21 para un torneo de dos semanas. El chico está ilusionado; el calendario, no tanto.` },
        ]),
        data: {},
        choices: [
          { id: 'liberar', label: 'Dejarle ir', desc: 'Dos partidos fuera. Volverá con experiencia… y quizá cansado.', effects: [neg('Fuera 2 partidos'), pos('Al volver: potencial +2 · moral +8'), neg('20%: vuelve cargado')] },
          { id: 'pactar', label: 'Pactar que vuelva antes', desc: 'Juega la fase de grupos y regresa.', effects: [neg('Fuera 1 partido'), pos('Al volver: potencial +1')] },
          { id: 'retener', label: 'No liberarle', desc: 'Aquí hace más falta.', effects: [neg('Su moral −12'), neg('Afición −2')] },
        ],
      };
    },
    resolve(c, ev, choice) {
      const p = findP(c, ev.playerId);
      if (!p) return 'El jugador ya no está en el club.';
      if (choice === 'retener') { moraleOne(p, -12); fans(c, -2); return `${p.name} se queda. No entiende por qué le cierras esa puerta.`; }
      const n = choice === 'liberar' ? 2 : 1;
      p.out = { kind: 'permiso', matches: n }; ensureLineup(c);
      schedule(c, { def: 'convocatoria', choice, at: later(c, n), playerId: p.id, data: {} });
      return `${p.name} hace la maleta con la sonrisa de oreja a oreja.`;
    },
  },
  {
    id: 'apuesta_tactica', news: 'vestuario', cooldown: 99,
    weight: (c) => (c.md >= 4 && totalMatchdays(c) - c.md >= 3 ? 0.35 : 0),
    headlines: () => ({ probar: 'El equipo ensaya una presión alta durante tres jornadas', no: 'El míster descarta el experimento táctico' }),
    create(c) {
      return {
        kicker: 'Vestuario · Pizarra',
        ...vary(c, 'apuesta_tactica', [
          { title: 'Tu segundo propone una revolución', body: 'Tu segundo entrenador llega con un plan: presión alta, línea adelantada, robar arriba. Pide tres jornadas para demostrar que funciona.' },
          { title: 'Una idea arriesgada en la pizarra', body: 'El cuerpo técnico ha preparado un sistema de presión tras pérdida. Exige mucho físico y fe ciega. Quieren probarlo tres partidos.' },
        ]),
        data: {},
        choices: [
          { id: 'probar', label: 'Probarlo tres jornadas', desc: 'Si sale bien, el equipo crecerá. Si no, habrá que dar explicaciones.', effects: [neg('Titulares −4 de físico'), neu('En 3 jornadas: 6+ puntos refuerza al grupo; 2 o menos lo hunde')] },
          { id: 'no', label: 'No tocar nada', desc: 'Lo que funciona no se toca.', effects: [pos('Junta +1')] },
        ],
      };
    },
    resolve(c, _ev, choice) {
      if (choice === 'no') { board(c, 1); return 'La idea vuelve al cajón. Tu segundo lo acepta sin entusiasmo.'; }
      fitness(starters(c), -4);
      schedule(c, { def: 'apuesta_tactica', choice, at: later(c, 3), data: { from: c.results.filter((r) => !r.comp).length } });
      return 'Primera semana de presión alta: la plantilla acaba exhausta y con ganas de ver si funciona.';
    },
  },
];

/** Veterano (30+) dispuesto y joven con margen de mejora. */
function mentorPair(c: Career): [Player, Player] | undefined {
  const sq = squad(c).filter((p) => !p.out);
  const vet = sq.filter((p) => p.age >= 30 && ['lider', 'profesional', 'leal', 'tranquilo'].includes(p.personality)).sort((a, b) => b.ovr - a.ovr)[0];
  const kid = sq.filter((p) => p.age <= 20 && p.pot >= p.ovr + 6).sort((a, b) => b.pot - a.pot)[0];
  return vet && kid ? [vet, kid] : undefined;
}
/** Joven con nivel para una selección inferior. */
const callUp = (c: Career) => squad(c).filter((p) => !p.out && p.age <= 21 && p.pot >= p.ovr + 4).sort((a, b) => b.ovr - a.ovr)[0];

// ——— Continuaciones: lo que pasa jornadas después de decidir ———
type Outcome = { kind: NewsKind; tone: Tone; title: string; body: string } | null;

const FOLLOW_UPS: Record<string, (c: Career, f: FollowUp, rng: Rng) => Outcome> = {
  problemas_personales(c, f, rng) {
    const p = findP(c, f.playerId);
    if (!p) return null;
    if (f.choice === 'centrarse') {
      if (rng.chance(0.5)) { moraleOne(p, -8); formUp([p], -0.5); return { kind: 'vestuario', tone: 'neg', title: `${p.name} no levanta cabeza`, body: `Pidió centrarse en el fútbol, pero no ha funcionado: ${p.name} está ausente en los entrenamientos y su rendimiento cae.` }; }
      moraleOne(p, 6); return { kind: 'vestuario', tone: 'pos', title: `El fútbol rescata a ${p.name}`, body: `${p.name} ha encontrado en el campo la vía de escape que necesitaba. Vuelve a sonreír.` };
    }
    moraleOne(p, f.choice === 'permiso' ? 12 : 8); formUp([p], f.choice === 'permiso' ? 0.3 : 0.2);
    return { kind: 'vestuario', tone: 'pos', title: `${p.name} vuelve con otra cara`, body: f.choice === 'permiso' ? `Tras unos días en casa, ${p.name} regresa con la cabeza despejada y agradecido por el gesto.` : `Las sesiones con el psicólogo empiezan a notarse: ${p.name} vuelve a ser el de siempre.` };
  },
  convocatoria(c, f, rng) {
    const p = findP(c, f.playerId);
    if (!p) return null;
    const grow = f.choice === 'liberar' ? 2 : 1;
    p.pot = Math.min(99, p.pot + grow); moraleOne(p, f.choice === 'liberar' ? 8 : 4);
    const tired = f.choice === 'liberar' && rng.chance(0.2);
    if (tired) p.fitness = Math.min(p.fitness, 70);
    return { kind: 'cantera', tone: 'pos', title: `${p.name} vuelve de la selección`, body: `${p.name} regresa de la sub-21 con más confianza y experiencia internacional${tired ? ', aunque llega con las piernas cargadas' : ''}.` };
  },
  veterano_mentor(c, f) {
    const kid = findP(c, f.playerId), vet = findP(c, f.data.vetId);
    if (!kid) return null;
    kid.pot = Math.min(99, kid.pot + 2); kid.ovr = Math.min(kid.pot, kid.ovr + 1); moraleOne(kid, 4);
    return { kind: 'cantera', tone: 'pos', title: `El pupilo de ${vet?.name ?? 'su mentor'} da un paso adelante`, body: `Semanas de trabajo extra se notan: ${kid.name} ha mejorado y en el cuerpo técnico hablan de un techo más alto.` };
  },
  chivato_rival(c, f, rng) {
    if (!rng.chance(0.3)) return null;
    board(c, -5); fans(c, -3);
    const r = club(c, String(f.data.opp)).name;
    return { kind: 'prensa', tone: 'neg', title: `Escándalo: el míster usó información robada al ${r}`, body: `La prensa destapa que recibiste los informes de un exempleado del ${r}. El palco pide explicaciones y la grada no lo entiende.` };
  },
  apuesta_tactica(c, f) {
    const pts = c.results.filter((r) => !r.comp).slice(Number(f.data.from)).reduce((sum, r) => {
      const home = r.home === c.clubId, gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
      return sum + (gf > ga ? 3 : gf === ga ? 1 : 0);
    }, 0);
    if (pts >= 6) { moraleAll(c, 5); board(c, 3); formUp(starters(c), 0.3); return { kind: 'vestuario', tone: 'pos', title: 'La presión alta funciona', body: `${pts} puntos en tres jornadas. El experimento táctico es ya la seña de identidad del equipo y el vestuario cree en él.` }; }
    if (pts <= 2) { moraleAll(c, -4); board(c, -3); return { kind: 'vestuario', tone: 'neg', title: 'El experimento táctico fracasa', body: `Solo ${pts} punto${s(pts)} en tres jornadas. La presión alta no ha funcionado y en el vestuario hay dudas.` }; }
    moraleAll(c, 1);
    return { kind: 'vestuario', tone: 'neu', title: 'Ni fu ni fa: la presión alta, en el aire', body: `${pts} puntos en tres jornadas con el nuevo sistema. Ni revolución ni desastre.` };
  },
};

/** Tras cada partido de liga: aplica las continuaciones que tocan. Las de otro club u otra temporada caducan. */
export function runFollowUps(c: Career, rng: Rng) {
  if (!c.followUps?.length) return;
  const now = abs(c);
  const live = c.followUps.filter((f) => f.clubId === c.clubId && Math.floor(f.at / 100) === c.season);
  c.followUps = live.filter((f) => f.at > now);
  for (const f of live.filter((x) => x.at <= now)) {
    const out = FOLLOW_UPS[f.def]?.(c, f, rng);
    if (out) addNews(c, out.kind, { title: out.title, body: out.body }, out.tone);
  }
  if (!c.followUps.length) delete c.followUps;
}
