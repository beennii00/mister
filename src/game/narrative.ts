// Narrativa local (sin IA): plantillas contextuales que reciben los MISMOS hechos
// estructurados que se envían al proveedor de IA. Si la IA falla, esto es lo que se ve.
import type { Rng } from './rng';
import { lcFirst } from './league';

export interface Text { title: string; body: string; quote?: { text: string; by: string } }

export type Mood = 'euforia' | 'positivo' | 'neutral' | 'critico' | 'crisis';

export interface MatchFacts {
  club: string; opponent: string; homeTeam: string; awayTeam: string; venue: 'casa' | 'fuera'; stadium: string;
  marcador: string; gf: number; ga: number;
  goles: { minuto: number; jugador: string; equipo: string; penalti?: boolean; asistencia?: string }[];
  mvp: { jugador: string; equipo: string; nota: number };
  posesion: number; tiros: number; tirosRival: number; xg: number; xgRival: number;
  expulsados: string[];
  racha: number; posicion: number; jornada: number; totalJornadas: number; objetivo: string; mister: string;
  remontada: boolean; golTardio: boolean;
  joyaGoleadora?: { jugador: string; edad: number; golesTemporada: number };
  confianzaJunta: number; animo: Mood;
  palabra?: MemoryFacts;
  reencuentro?: string;      // el rival es un club del pasado del míster
}

/** Memoria de la carrera que reciben la IA y las plantillas locales (ver promises.ts → memoryFacts). */
export interface MemoryFacts {
  credibilidad: number;
  promesasActivas: { compromiso: string; protagonista: string; progreso: string; quedanJornadas: number }[];
  promesasRecientes: { compromiso: string; protagonista: string; estado: 'cumplida' | 'incumplida' }[];
  recuerdos: { quien: string; recuerdo: string; temporada?: number; tipo?: string }[];
}

/** Una frase de crónica que recuerda la palabra del míster, si hay algo que recordar. */
export function palabraLine(m: MemoryFacts | undefined, mister: string): string {
  const a = m?.promesasActivas[0];
  if (a) {
    const left = a.quedanJornadas ? `quedan ${a.quedanJornadas} ${a.quedanJornadas === 1 ? 'jornada' : 'jornadas'}` : 'sin margen';
    return `La palabra de ${mister} sigue en juego: «${a.compromiso.charAt(0).toLowerCase()}${a.compromiso.slice(1)}» (${a.progreso}, ${left}).`;
  }
  const r = m?.promesasRecientes[0];
  if (r) return r.estado === 'cumplida' ? `En el vestuario aún se comenta que ${mister} cumplió con ${r.protagonista}.` : `En la grada nadie olvida que ${mister} no cumplió con ${r.protagonista}.`;
  return '';
}

const fmtMin = (m: number) => (m > 90 ? `90+${m - 90}'` : `${m}'`);
const ordinal = (n: number) => `${n}º`;

export function moodFrom(streak: number, position: number, target: number, lastResult: 'W' | 'D' | 'L', matchday = 99): Mood {
  const table = matchday >= 5; // la clasificación no dice nada en las primeras jornadas
  if (streak >= 4 || (table && lastResult === 'W' && position <= Math.max(1, target - 2))) return 'euforia';
  if (streak <= -4 || (table && position >= target + 4)) return 'crisis';
  if (streak <= -2 || (table && position >= target + 2)) return 'critico';
  if (lastResult === 'W' || position <= target) return 'positivo';
  return 'neutral';
}

export function matchReport(f: MatchFacts, rng: Rng): Text {
  const won = f.gf > f.ga, lost = f.gf < f.ga, margin = Math.abs(f.gf - f.ga);
  const ours = f.goles.filter((g) => g.equipo === f.club);
  const last = ours[ours.length - 1];
  const first = f.goles[0];
  const sc = `(${f.marcador.match(/\d+-\d+/)?.[0] ?? ''})`;
  let titles: string[];
  if (won && margin >= 3) titles = [`${f.club} arrolla al ${f.opponent} ${sc}`, `Exhibición de ${f.club} ante el ${f.opponent} ${sc}`, `${f.mvp.jugador} lidera la goleada de ${f.club}`];
  else if (won && f.golTardio && last) titles = [`${last.jugador} rescata la victoria en el ${fmtMin(last.minuto)}`, `Final de infarto: ${f.club} gana sobre la bocina ${sc}`];
  else if (won && f.remontada) titles = [`Remontada con carácter: ${f.club} tumba al ${f.opponent}`, `${f.club} da la vuelta al partido ante el ${f.opponent} ${sc}`];
  else if (won && margin === 1) titles = [`${f.club} sufre, pero suma tres puntos ante el ${f.opponent}`, `Victoria trabajada de ${f.club} ${sc}`, `${(last ?? first)?.jugador ?? f.mvp.jugador} decide en ${f.stadium}`];
  else if (won) titles = [`${f.club} se impone al ${f.opponent} ${sc}`, `Tres puntos de oro para ${f.club} ${sc}`];
  else if (!lost && f.gf === 0) titles = [`Empate sin goles entre ${f.homeTeam} y ${f.awayTeam}`, `Mucho músculo y ningún gol en ${f.stadium}`];
  else if (!lost) titles = [`Reparto de puntos en ${f.stadium} ${sc}`, `${f.club} y ${f.opponent} firman tablas ${sc}`];
  else if (f.racha <= -3) titles = [`La crisis se agrava: ${f.club} encadena ${-f.racha} derrotas`, `Otra derrota y van ${-f.racha}: ${f.club} toca fondo`];
  else if (margin >= 3) titles = [`Noche negra para ${f.club} ${sc}`, `El ${f.opponent} desnuda a ${f.club} ${sc}`];
  else titles = [`El ${f.opponent} castiga a ${f.club} ${sc}`, `${f.club} se deja los puntos ante el ${f.opponent} ${sc}`];

  const p1 = f.goles.length === 0
    ? `Noventa minutos sin goles en ${f.stadium}. ${f.tiros > f.tirosRival ? `${f.club} lo intentó más (${f.tiros} remates por ${f.tirosRival}), pero le faltó colmillo.` : `El ${f.opponent} tuvo más llegada (${f.tirosRival} remates por ${f.tiros}) y ${f.club} se agarró al empate.`}`
    : `${first.jugador} abrió el marcador en el ${fmtMin(first.minuto)}${first.penalti ? ' desde el punto de penalti' : first.asistencia ? ` tras un pase de ${first.asistencia}` : ''}${f.goles.length > 1 ? `. Después llegaron los tantos de ${f.goles.slice(1).map((g) => `${g.jugador} (${fmtMin(g.minuto)})`).join(', ')}` : ''}. Resultado final: ${f.marcador}.`;
  const p2 = `${f.club} tuvo el ${f.posesion}% del balón y remató ${f.tiros} veces (${f.xg.toFixed(2)} xG) por ${f.tirosRival} del rival. ${f.mvp.jugador} fue el mejor sobre el césped, con un ${f.mvp.nota.toFixed(1)}.${f.expulsados.length ? ` La expulsión de ${f.expulsados.join(' y ')} condicionó el guion.` : ''}${f.joyaGoleadora ? ` Y ojo a ${f.joyaGoleadora.jugador}: con ${f.joyaGoleadora.edad} años ya suma ${f.joyaGoleadora.golesTemporada} goles esta temporada.` : ''}`;
  const ctx: Record<Mood, string[]> = {
    euforia: [`La grada ya canta el nombre de ${f.mister}. ${f.club} es ${ordinal(f.posicion)} tras ${f.jornada} jornadas y el objetivo (${lcFirst(f.objetivo)}) parece hasta corto.`, `${f.club} vuela: ${ordinal(f.posicion)} en la tabla y una afición que vuelve a soñar.`],
    positivo: [`Con este resultado, ${f.club} es ${ordinal(f.posicion)} tras ${f.jornada} jornadas, en línea con el objetivo: ${lcFirst(f.objetivo)}.`, `${f.club} ocupa la ${ordinal(f.posicion)} plaza y el proyecto de ${f.mister} sigue creciendo.`],
    neutral: [`${f.club} es ${ordinal(f.posicion)} tras ${f.jornada} jornadas. Quedan ${f.totalJornadas - f.jornada} finales por delante.`, `La tabla sitúa a ${f.club} en la ${ordinal(f.posicion)} posición. Ni euforia ni drama.`],
    critico: [`${f.club} cae a la ${ordinal(f.posicion)} posición y el objetivo (${lcFirst(f.objetivo)}) empieza a alejarse. Las primeras dudas sobre ${f.mister} ya se escuchan en la grada.`, `Momento delicado: ${ordinal(f.posicion)} en la tabla y una afición que pide explicaciones.`],
    crisis: [`La situación es crítica: ${f.club} es ${ordinal(f.posicion)} y la confianza de la junta en ${f.mister} está bajo mínimos. El palco ya no disimula su malestar.`, `Crisis abierta. ${f.club} es ${ordinal(f.posicion)}, lejos del objetivo, y el banquillo de ${f.mister} tiembla.`],
  };
  const quotes = won
    ? ['Estoy orgulloso del grupo. Hoy hemos competido como un equipo grande.', 'Tres puntos que valen mucho. El vestuario se los merece.', 'No hay que volverse locos, pero este es el camino.']
    : lost
      ? f.animo === 'crisis' || f.animo === 'critico'
        ? ['Asumo la responsabilidad. Nadie está más dolido que este vestuario.', 'No busco excusas. Hay que dar la cara y levantarse ya.']
        : ['Hoy no ha salido. Toca analizar, corregir y volver a competir.', 'Duele, pero la temporada es larga. Aprenderemos de esto.']
      : ['Un punto que sabe a poco, pero seguimos sumando.', 'Partido igualado. Nos vamos con la sensación de que pudimos ganar.'];
  const p3 = [f.reencuentro ?? '', rng.pick(ctx[f.animo]), palabraLine(f.palabra, f.mister)].filter(Boolean).join(' ');
  return { title: rng.pick(titles), body: [p1, p2, p3].join('\n\n'), quote: { text: rng.pick(quotes), by: f.mister } };
}

export function signingText(f: { jugador: string; edad: number; posicion: string; club: string; procedencia: string; precio: string; salario: string; contrato: number; media: number; potencial: number; operacion?: 'traspaso' | 'libre' | 'cesion' }, rng: Rng): Text {
  const young = f.edad <= 21;
  return {
    title: rng.pick([`Oficial: ${f.jugador} firma por ${f.club}`, `${f.club} cierra el fichaje de ${f.jugador}`, `${f.jugador}, nuevo jugador de ${f.club}`]),
    body: `${f.club} ha hecho oficial la incorporación de ${f.jugador} (${f.edad} años, ${f.posicion.toLowerCase()}) ${f.operacion === 'libre' ? `como agente libre, con una prima de fichaje de ${f.precio}. Firma por ${f.contrato} temporadas` : f.operacion === 'cesion' ? `cedido por el ${f.procedencia} hasta final de temporada, con un canon de ${f.precio}. Cobrará ${f.salario} anuales mientras dure la cesión` : `procedente del ${f.procedencia} por ${f.precio}. Firma por ${f.contrato} temporadas`}${f.operacion === 'cesion' ? '' : ` con un salario de ${f.salario} anuales`}.\n\n${young ? `Una apuesta de futuro: los ojeadores le ven techo de ${f.potencial} y en el club confían en que explote pronto.` : `Llega para rendir desde el primer día: su nivel actual (${f.media}) le sitúa como opción inmediata para el once.`}`,
  };
}

export function saleText(f: { jugador: string; club: string; comprador: string; precio: string; beneficio?: string; estrella: boolean }, rng: Rng): Text {
  return {
    title: rng.pick([`${f.jugador} deja ${f.club} rumbo al ${f.comprador}`, `Venta cerrada: ${f.jugador} se marcha al ${f.comprador}`]),
    body: `${f.club} ha traspasado a ${f.jugador} al ${f.comprador} por ${f.precio}.${f.beneficio ? ` La operación deja un beneficio de ${f.beneficio} respecto a lo que costó.` : ''}\n\n${f.estrella ? 'Una salida dolorosa: era una de las piezas clave del equipo, y parte de la grada no lo ha entendido.' : 'Una salida que el vestuario asume con normalidad y que da aire a las cuentas.'}`,
  };
}

export function rumorText(f: { jugador: string; club: string; interesado: string; cifra: string }, rng: Rng): Text {
  return {
    title: rng.pick([`El ${f.interesado} pregunta por ${f.jugador}`, `${f.jugador}, en la agenda del ${f.interesado}`]),
    body: `Según fuentes cercanas a la negociación, el ${f.interesado} ha puesto sobre la mesa ${f.cifra} por ${f.jugador}. En ${f.club} no tienen prisa por vender, pero la cifra obliga a escuchar.`,
  };
}

export function breakoutText(f: { jugador: string; edad: number; goles: number; club: string; posicion: string }, rng: Rng): Text {
  return {
    title: rng.pick([`Ha nacido una estrella: ${f.jugador} ya suma ${f.goles} goles`, `${f.jugador}, ${f.edad} años y ${f.goles} goles: el fenómeno de ${f.club}`]),
    body: `Con apenas ${f.edad} años, ${f.jugador} se ha convertido en la gran revelación de la liga. Sus ${f.goles} goles esta temporada tienen a media Europa tomando nota.\n\nEn ${f.club} piden calma, pero en la grada ya hay camisetas con su dorsal.`,
  };
}

export function financeText(f: { club: string; caja: string; masaSalarial: string }, rng: Rng): Text {
  return {
    title: rng.pick([`Números rojos en las oficinas de ${f.club}`, `Alarma económica en ${f.club}`]),
    body: `La caja del club está en ${f.caja} y la masa salarial anual asciende a ${f.masaSalarial}. En el consejo ya se habla de ventas obligadas y de recortes si la situación no se corrige pronto.`,
  };
}

export function leaderText(f: { lider: string; puntos: number; jornada: number; perseguidor: string; distancia: number }, rng: Rng): Text {
  return {
    title: rng.pick([`${f.lider} asalta el liderato`, `Cambio en la cima: ${f.lider}, nuevo líder`]),
    body: `Tras la jornada ${f.jornada}, ${f.lider} manda en la tabla con ${f.puntos} puntos, ${f.distancia === 0 ? `empatado con el ${f.perseguidor}` : `${f.distancia} por delante del ${f.perseguidor}`}. La liga se aprieta.`,
  };
}

export function seasonStoryText(f: {
  club: string; mister: string; temporada: string; posicion: number; objetivo: string; cumplido: boolean; puntos: number;
  campeon: string; maximoGoleador?: string; golesGoleador?: number; revelacion?: string; premio: string;
}, rng: Rng): Text {
  const title = f.posicion === 1
    ? `${f.club}, campeón de liga`
    : f.cumplido ? rng.pick([`Misión cumplida para ${f.club}`, `${f.club} cierra una temporada para recordar`]) : rng.pick([`${f.club} suspende: temporada por debajo de lo exigido`, `Un curso para olvidar en ${f.club}`]);
  const body = [
    `${f.club} termina la temporada ${f.temporada} en la ${ordinal(f.posicion)} posición con ${f.puntos} puntos. El objetivo era ${lcFirst(f.objetivo)}: ${f.cumplido ? 'cumplido' : 'no cumplido'}. El título fue para ${f.campeon}.`,
    f.maximoGoleador ? `${f.maximoGoleador} fue el máximo goleador del equipo con ${f.golesGoleador} tantos${f.revelacion ? `, y ${f.revelacion} se destapó como la gran revelación del curso` : ''}.` : '',
    `El club ingresa ${f.premio} en premios. ${f.cumplido ? `La junta renueva su confianza en ${f.mister}.` : `La junta exige a ${f.mister} una reacción inmediata.`}`,
  ].filter(Boolean);
  return { title, body: body.join('\n\n') };
}

export function promiseText(f: { club: string; mister: string; promesa: string; protagonista: string; estado: 'cumplida' | 'incumplida'; motivo?: string; progreso: string; credibilidad: number; consecuencia: string }, rng: Rng): Text {
  const kept = f.estado === 'cumplida';
  const title = kept
    ? rng.pick([`${f.mister} cumple su palabra con ${f.protagonista}`, `Promesa cumplida: ${f.mister} no falla a ${f.protagonista}`])
    : rng.pick([`${f.mister} falta a su palabra con ${f.protagonista}`, `Promesa rota en ${f.club}`]);
  const how = kept ? 'ha cumplido' : f.motivo ? `no ha cumplido: ${f.protagonista} ${f.motivo}` : 'no ha cumplido';
  return {
    title,
    body: `«${f.promesa}». Eso prometió ${f.mister}, y ${how} (${f.progreso}).\n\n${f.consecuencia} ${kept ? 'Su palabra gana peso' : 'Su palabra pierde valor'}: la credibilidad del míster queda en ${f.credibilidad} sobre 100.`,
  };
}
