// Typed domain model. The engine (src/game/*) is the single source of truth;
// UI and AI only read these structures.
import type { Dilemma } from './dilemmas';

export type Position = 'POR' | 'DFC' | 'LAT' | 'MCD' | 'MC' | 'MCO' | 'EXT' | 'DC';
export type Formation = '4-3-3' | '4-4-2' | '4-2-3-1' | '3-5-2' | '5-3-2';
export type Approach = 'defensivo' | 'equilibrado' | 'ofensivo' | 'contragolpe';
export type Difficulty = 'facil' | 'normal' | 'dificil';
export type Personality =
  | 'lider' | 'profesional' | 'ambicioso' | 'temperamental'
  | 'leal' | 'irregular' | 'tranquilo' | 'showman';
export type CrestPattern = 'stripes' | 'hoops' | 'halves' | 'sash' | 'chevron' | 'quarters' | 'plain' | 'cross';

export interface SeasonStats {
  apps: number; goals: number; assists: number; ratingSum: number;
  cleanSheets: number; yellow: number; red: number; motm: number;
}

export interface Player {
  id: string;
  name: string;
  age: number;
  nat: string;
  pos: Position;
  ovr: number;
  pot: number;
  wage: number;        // € por temporada
  contract: number;    // temporadas restantes
  morale: number;      // 0-100
  form: number;        // media móvil de valoraciones (4-9.5)
  fitness: number;     // 0-100
  personality: Personality;
  bond?: number;       // 0-100: vínculo con el míster (confianza acumulada; sin definir = 50). La moral es el ánimo de hoy
  number: number;
  academy: boolean;
  boughtFor?: number;
  signedSeason?: number;
  out?: { kind: 'lesion' | 'sancion' | 'permiso'; matches: number };   // permiso: ausencia pactada (familia, selección)
  season: SeasonStats;
  startOvr: number;    // media al empezar la temporada
  loan?: { from: string; season: number };   // cedido por otro club: vuelve a él al acabar esa temporada
}

export interface ClubIdentity {
  id: string;
  name: string;
  short: string;
  city: string;
  stadium: string;
  founded: number;
  colors: [string, string];
  pattern: CrestPattern;
}

export type Division = 1 | 2 | 3;

export interface Club extends ClubIdentity {
  division: Division;  // 1ª, 2ª o 3ª de la Liga Meridional (los invitados europeos cuentan como 1)
  base: number;        // nivel de referencia del club
  squad: Player[];
  formation: Formation;
  approach: Approach;
  style: Approach;     // planteamiento habitual de la IA (visible en la previa)
  homeAdv: number;     // ventaja de jugar en casa (1.1 por defecto)
  captainId?: string;
}

// ——— Partido en curso (serializable: se guarda en el descanso) ———
export interface SideState {
  clubId: string;
  lineup: string[];            // once actual, en el orden de los puestos de la formación
  starters: string[];
  formation: Formation;
  approach: Approach;
  openingApproach: Approach;
  boost: number;
  eff: number[];
  active: boolean[];
  yellows: string[];
  sentOff: string[];
  reds: number; goals: number; shots: number; onTarget: number; xg: number; saves: number;
  cardMult: number;            // charla del descanso
  concededMult: number;
  talk?: 'exigir' | 'calmar';
  subs: { out: string; in: string; min: number }[];
}

export type CupId = 'copa' | 'europa';

export interface LiveMatch {
  meta: { season: number; md: number; fixtureId: string; neutral?: boolean; friendly?: boolean; comp?: CupId };
  home: SideState;
  away: SideState;
  possH: number;
  minute: number;              // último minuto simulado
  end: number;                 // final con el añadido
  events: MatchEvent[];
  tally: Record<string, { goals: number; assists: number; saves: number; yellow: number; red: number }>;
  /** Partido jugado en la pizarra: ocasiones que quedan, la última y la que está en curso. */
  pizarra?: { side: 'home' | 'away'; attack: number; defend: number; last: number; moment?: KeyMoment };
}

export interface HalftimeChange {
  approach?: Approach;
  talk?: 'exigir' | 'calmar';
  subs?: { out: string; in: string }[];
  swaps?: [string, string][];   // titulares que se intercambian el puesto (antes de los cambios)
}

export interface PendingMatch {
  live: LiveMatch;
  rngState: number;
  stage?: 'halftime' | 'moment';  // dónde está parado (sin definir: en el descanso)
  half?: 1 | 2;
  from?: number;                  // minuto desde el que la retransmisión sigue contando
}

export interface Fixture {
  id: string;
  md: number;
  home: string;
  away: string;
  result?: { hg: number; ag: number };
  comp?: CupId;        // eliminatoria de copa (no se guarda en `fixtures`: sale del cuadro)
  round?: string;
  neutral?: boolean;
}

// ——— Eliminatorias a partido único (Copa Meridional y Copa Continental) ———
export interface CupTie {
  id: string;
  home: string;
  away: string;
  neutral?: boolean;                                      // la final se juega en campo neutral
  result?: { hg: number; ag: number; pens?: [number, number] };
  winner?: string;
}

export interface CupRound {
  name: string;
  md: number;          // se juega entre semana, antes de la jornada de liga con este número
  ties: CupTie[];      // vacío hasta el sorteo
}

export interface Cup {
  id: CupId;
  name: string;
  rounds: CupRound[];
  seeded: string[];    // clubes que entran directamente en la segunda ronda
  champion?: string;
}

export type MatchEventType = 'gol' | 'amarilla' | 'roja' | 'lesion' | 'parada' | 'palo' | 'descanso' | 'final' | 'ocasion';

export interface MatchEvent {
  min: number;
  type: MatchEventType;
  side: 'home' | 'away' | null;
  playerId?: string;
  player?: string;
  assist?: string;
  assistId?: string;
  penalty?: boolean;
  matches?: number;   // partidos de baja (lesiones)
  pizarra?: 'ataque' | 'defensa';   // jugada resuelta por el míster en la pizarra
}

/** Ocasión clave de un partido jugado en la pizarra: el motor se para y el míster la resuelve. */
export interface KeyMoment {
  min: number;
  side: 'home' | 'away';      // quién tiene la ocasión
  kind: 'ataque' | 'defensa'; // ataque: ocasión tuya; defensa: el rival te presiona la salida
  shooterId: string;
  xg: number;
  conv: number;               // probabilidad de gol que habría tenido simulada
}

export interface PlayerRating {
  id: string; name: string; side: 'home' | 'away'; pos: Position; slot: Position;
  rating: number; goals: number; assists: number;
}

export interface MatchResult {
  fixtureId: string;
  season: number;
  md: number;
  home: string;
  away: string;
  hg: number;
  ag: number;
  events: MatchEvent[];
  stats: { possession: [number, number]; shots: [number, number]; onTarget: [number, number]; xg: [number, number] };
  ratings: PlayerRating[];
  mvp: string;
  lineups: { home: string[]; away: string[] };
  subs?: { side: 'home' | 'away'; out: string; in: string; min: number }[];
  approaches?: { home: [Approach, Approach]; away: [Approach, Approach] }; // primera y segunda parte
  friendly?: boolean;
  comp?: CupId;                // partido de copa (sin comp: liga)
  pens?: [number, number];     // tanda de penaltis si la eliminatoria acabó en empate
}

export type NewsKind = 'cronica' | 'mercado' | 'junta' | 'vestuario' | 'liga' | 'rumor' | 'prensa' | 'temporada' | 'cantera' | 'finanzas';
export type Tone = 'pos' | 'neg' | 'neu';

export interface NewsItem {
  id: string;
  season: number;
  md: number;
  kind: NewsKind;
  title: string;
  body: string;
  quote?: { text: string; by: string };
  tone: Tone;
  ai: boolean;
  clubId?: string;   // club que dirigía el míster cuando salió (las antiguas no lo traen)
}

export interface EffectTag { text: string; tone: Tone; promise?: boolean }

// ——— La palabra del míster: promesas verificables y memoria del mundo ———
export type PromiseKind = 'playing_time' | 'no_sell' | 'points_target' | 'sign_position';
export type Line = 'defensa' | 'medio' | 'ataque';

export interface MisterPromise {
  id: string;
  kind: PromiseKind;
  targetId: string;          // id de jugador, o 'junta' / 'aficion'
  targetName: string;        // nombre en el momento de prometer (para textos)
  season: number;
  createdMd: number;         // primera jornada que cuenta
  deadlineMd: number;        // última jornada que cuenta (incluida)
  status: 'pending' | 'kept' | 'broken';
  resolvedMd?: number;
  text: string;              // el compromiso en palabras
  source: string;            // evento que la originó
  need: number;              // titularidades, puntos o fichajes exigidos
  progress: number;
  counted: number;           // partidos ya contabilizados
  window: number;            // partidos que abarca el plazo
  line?: Line;               // refuerzo prometido
  minOvr?: number;
  baseline?: string[];       // plantilla al prometer el refuerzo
  playerId?: string;         // jugador implicado (refuerzo: el capitán que lo pidió)
}

export interface Memory {
  id: string;
  season: number;
  md: number;
  subjectId: string;         // jugador, 'junta' o 'aficion'
  subjectName: string;
  tone: Tone;
  text: string;              // en boca del protagonista
  weight: number;            // relevancia para la narrativa
  promiseId?: string;
  kind?: 'promesa' | 'hito' | 'club';   // de dónde sale: una promesa, un hito deportivo o un cambio de banquillo (sin tipo: promesa)
  clubId?: string;           // club en el que ocurrió
}

export interface EventChoice {
  id: string;
  label: string;
  desc: string;
  effects: EffectTag[];
  disabled?: string;
}

/** Continuación de una decisión: se resuelve tras la jornada `at` (temporada·100 + jornada) si el míster sigue en el club. */
export interface FollowUp {
  def: string;                 // evento que la originó
  choice: string;
  at: number;
  clubId: string;
  playerId?: string;
  data: Record<string, number | string>;
}

/** Lo que hace que un jugador escriba al míster. */
export type ChatTopic = 'banquillo' | 'gol' | 'vuelta' | 'contrato' | 'moral' | 'oferta' | 'oportunidad' | 'capitan';

export interface ChatMsg {
  id: string;
  at: number;                  // jornada absoluta (temporada·100 + jornada)
  from: 'jugador' | 'mister' | 'nota';
  text: string;
  ai?: boolean;
}

/** Mensaje del jugador que espera respuesta. Si caduca sin contestar, pesa en el vínculo. */
export interface ChatPrompt {
  topic: ChatTopic;
  at: number;
  expires: number;
}

export interface ChatThread {
  msgs: ChatMsg[];
  prompt?: ChatPrompt;
  unread?: boolean;
  last?: Partial<Record<ChatTopic | 'charla', number>>;   // última jornada absoluta de cada tema (enfriamiento)
  seq?: number;                // contador para los id de mensaje
}

export interface GameEvent {
  id: string;
  def: string;
  season: number;
  md: number;
  kicker: string;
  title: string;
  body: string;
  playerId?: string;
  data: Record<string, number | string>;
  choices: EventChoice[];
  ai: boolean;
}

/** Tipo de operación: traspaso (se paga al club), libre (sin club: prima de fichaje) o cesión (vuelve a su club al acabar la temporada). */
export type MarketDeal = 'traspaso' | 'libre' | 'cesion';
/** Perfil con el que se genera un anuncio. */
export type MarketProfile = 'promesa' | 'plenitud' | 'veterano' | 'ganga' | 'estrella';

export interface MarketPlayer extends Player {
  fromClub: string;
  price: number;        // traspaso, prima de fichaje (libre) o canon de cesión: lo que se paga al firmar
  wageDemand: number;
  deal?: MarketDeal;    // sin definir = traspaso (guardados anteriores)
  profile?: MarketProfile;
  until?: number;       // jornada absoluta (temporada·100 + jornada) en la que otro club se lo lleva
  hardened?: boolean;   // tras un regateo fallido: más caro y sin rebajas
  star?: boolean;       // fichaje de nivel superior al del once (caro, salario alto)
}

export interface Offer {
  id: string;
  playerId: string;
  fromClub: string;
  amount: number;
  expiresMd: number;
  hardened?: boolean;   // tras una contraoferta rechazada: mantiene su cifra y no negocia más
}

export interface Challenge {
  id: string;
  target: number;
  done: boolean;
}

export interface LedgerEntry { season: number; md: number; label: string; amount: number }

export interface SeasonPulse { board: number; fans: number; morale: number; balance: number; md?: number }
/** Una decisión de despacho, tal como la contó la prensa. `weight`: cuántas consecuencias tenía (más si comprometía la palabra). */
export interface SeasonDecision { md: number; title: string; choice: string; tone: Tone; weight: number }

export interface SeasonSummary {
  season: number;
  year: number;
  position: number;
  target: number;
  met: boolean;
  points: number;
  w: number; d: number; l: number; gf: number; ga: number;
  prize: number;
  bonus: number;
  sponsorPenalty: number;
  topScorer?: { name: string; goals: number };
  bestPlayer?: { name: string; avg: number };
  breakout?: { name: string; from: number; to: number; age: number };
  champion: string;
  relegated: string[];         // los dos últimos de 1ª
  promoted?: string[];         // los dos primeros de 2ª
  down2?: string[];            // los dos últimos de 2ª
  up3?: string[];              // los dos primeros de 3ª
  clubId?: string;             // club que dirigía el usuario esa temporada
  club?: string;
  division?: Division;         // donde jugó el usuario (los resúmenes antiguos: 1ª)
  cupRuns?: { name: string; reached: string; won: boolean }[];
  decisions?: SeasonDecision[];  // las que marcaron el curso (máx. 4)
  boardDelta: number;
  changes: { name: string; age: number; from: number; to: number }[];
  story: { id: string; title: string; body: string; ai: boolean };
}

export interface NarrativeRequest {
  id: string;
  kind: 'cronica' | 'noticia' | 'evento' | 'temporada' | 'mensaje';
  target: 'news' | 'event' | 'season' | 'chat';
  targetId: string;
  facts: Record<string, unknown>;
}

export interface CareerStats {
  wins: number; draws: number; losses: number;
  streak: number;        // >0 victorias seguidas, <0 derrotas seguidas
  unbeaten: number;
  bestStreak: number;
  signedU21: number;
  profitSales: number;
  bigWins: number;
  top3: number;
  titles: number;
  overObjective: number;
  seasonsDone: number;
  maxBalance: number;
  midTableSierra: number;
  cups: number;          // Copas Meridionales ganadas
  euroTitles: number;    // Copas Continentales ganadas
  promotions: number;    // ascensos de división
}

export interface Career {
  version: number;
  id: string;
  seed: number;
  daily: boolean;
  dailyScenario?: string;     // escenario del reto del día (daily.ts)
  dailyDate?: string;         // fecha UTC del reto
  dailyAttempt?: number;      // intento de ese día (solo el primero vale para comparar)
  manager: string;
  clubId: string;
  difficulty: Difficulty;
  season: number;
  year: number;
  md: number;                 // próxima jornada (1..totalMd)
  phase: 'season' | 'season_end' | 'unemployed' | 'fired';
  firedReason?: string;
  retired?: boolean;          // fin de carrera por decisión propia (rechazó las ofertas del paro), no por cese
  sackedBy?: string[];        // clubes que han cesado al míster en esta carrera (no vuelven a ofrecerle el banquillo)
  clubs: Club[];              // las tres divisiones de la Liga Meridional
  guests: Club[];             // rivales extranjeros de la Copa Continental de esta temporada
  cups: Cup[];                // cuadros de la temporada en curso
  fixtures: Fixture[];        // liga: las tres divisiones
  results: MatchResult[];     // partidos del usuario en la temporada actual (liga y copas)
  lineup: (string | null)[];
  balance: number;
  ledger: LedgerEntry[];
  board: { confidence: number; target: number; originalTarget: number };
  fans: number;
  news: NewsItem[];
  events: GameEvent[];        // pendientes de decisión
  eventLog: Record<string, number>;
  eventCount?: Record<string, number>;   // veces que ha salido cada evento en la carrera (para no repetirlos)
  variantUse?: Record<string, number>;   // redacciones ya usadas de cada situación (rotan en vez de repetirse)
  followUps?: FollowUp[];     // consecuencias de una decisión que llegan jornadas después
  chats?: Record<string, ChatThread>;   // conversaciones con cada jugador de la plantilla actual
  talks?: { at: number; used: number }; // charlas que ha abierto el míster en la jornada `at`
  dilemmas?: Dilemma[];       // dilemas inventados por la IA, en reserva hasta que el motor saque uno
  market: MarketPlayer[];
  jugada?: { at: number; score: number; grade: string };   // sesión táctica de la jornada `at` (solo la primera da premio)
  offers: Offer[];
  challenges: Challenge[];
  stats: CareerStats;
  seasonLog: {
    beatLeader: number; boldPress: number;
    start?: SeasonPulse;            // cómo estaban junta, afición, vestuario y caja al empezar el curso (o al llegar al club)
    decisions?: SeasonDecision[];   // decisiones de despacho de la temporada (máx. 12)
  };
  mods: {
    loanPerMd: number; loanLeft: number;
    staffCuts: boolean;
    sponsorClause: number;
    oppBoost: number;          // próximo rival motivado (rueda de prensa)
    pressBold: boolean;
    bonusMult: number;
    stadiumNamed: boolean;                 // el naming del estadio es permanente
    devPlans: Record<string, number>;      // jugador → temporada en la que tuvo plan de desarrollo
    cupBonus: number;                      // prima prometida a la plantilla si pasa la próxima eliminatoria
    marginSeason?: number;                 // temporada en la que esta junta ya concedió margen (una vez por temporada)
  };
  history: SeasonSummary[];
  pendingSeason?: SeasonSummary;
  narratives: NarrativeRequest[];
  lastMatchId?: string;
  pendingMatch?: PendingMatch;  // partido del usuario detenido en el descanso
  perks: string[];
  promises: MisterPromise[];
  memories: Memory[];
  credibility: number;        // 0-100: cuánto vale la palabra del míster
  startDivision: Division;    // donde empezó la carrera (logro «Del barro a la gloria»)
  jobOffers: JobOffer[];      // banquillos sobre la mesa (en el paro o por mérito al final del curso)
  facilities: Facilities;     // estadio y ciudad deportiva del club actual
  idolId?: string;            // ídolo de la afición
  officeNext: number;         // próxima jornada (temporada·100 + jornada) en la que hay acción de despacho
}

/** Rasgo de la junta directiva de un club. */
export type BoardTrait = 'impaciente' | 'paciente' | 'vendedor' | 'canterano';

export interface JobOffer {
  clubId: string;
  kind: 'emergencia' | 'merito';
  target: number;             // objetivo que exigirá la junta
}

export type ProjectKind = 'ampliacion' | 'animacion' | 'palcos' | 'residencia' | 'rendimiento';

export interface Facilities {
  level: 1 | 2 | 3;           // 1 municipal, 2 profesional, 3 coliseo
  baseLevel: 1 | 2 | 3;       // nivel con el que llegó el míster (la taquilla se mide contra él)
  built: ProjectKind[];       // obras terminadas (sin contar las ampliaciones)
  project?: { kind: ProjectKind; doneAt: number };
}

export interface Meta {
  unlocked: Record<string, { season: number; club: string; date: string; career?: string }>;
  spent: number;
  perks: string[];
  careers: CareerRecord[];
  dailyLog?: Record<string, { scenario: string; attempts: number; first?: { success: boolean; detail: string } }>;
  jugada?: { best: number; plays: number; daily?: Record<string, number> };   // récords de «La última jugada»
}

/** Ficha de una carrera terminada o abandonada. `best` es el mejor puesto final y `bestDiv` su división (0 si no acabó ninguna temporada). */
export interface CareerRecord {
  id: string; manager: string; club: string; seasons: number; best: number; bestDiv?: Division; titles: number;
  end: 'Destituido' | 'Retirado' | 'Abandonada' | string; date: string;
}
