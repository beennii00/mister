# MÍSTER — football management roguelike

**▶ Play it: [mister-blond.vercel.app](https://mister-blond.vercel.app)** (public demo, local narrator; the AI narrative runs when self-hosted with an API key)

![Cover](docs/portada.jpg)

| Manager's office | «La última jugada» minigame |
|---|---|
| ![Dashboard](docs/despacho.jpg) | ![Minigame](docs/jugada.jpg) |

**Stack:** React 19 · TypeScript · Vite · Express 5 · Vitest (275+ tests) · Claude API (server-side, schema-validated output)

Browser football-management game (UI in Spanish) with a real match engine, consequential decisions, multi-season careers, achievements with a meta-progression layer, and AI-written press coverage grounded in engine facts.

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (Express + Vite, one process)
npm test           # engine, saves, transactions, events, halftime, AI layer and server limits
npm run typecheck
npm run build && npm start   # production build served by the same server
```

Requires Node 22.12+ or 24+ (Vite 8 and Vitest 5; the server uses `process.loadEnvFile`). CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on Node 22 and 24. `npm start` runs the TypeScript server with `tsx`, which is a runtime dependency, so `npm ci --omit=dev` is enough in production after building.

Balance report over many seeds (takes several minutes; same parameters, same report):

```bash
npm run balance -- --seeds 24 --seasons 3 --out report.md --json report.json
npm run balance -- --clubs castrillo,minera --difficulty normal,dificil --strategies pasivo,gestor --compare report.json
```

Three bot strategies (`pasivo`, `gestor`, `tactico`) play full careers per division, club and difficulty. Sackings that end in the job market count as sackings, the bot then takes the first offer and the career goes on. Bots never make promises, never sell their star through an event and only accept harder objectives they are already meeting: they flag extremes, they do not predict how people play (`scripts/balance-lib.ts`).

## AI narrative (optional)

Copy `.env.example` to `.env` and set:

```
ANTHROPIC_API_KEY=sk-ant-...
AI_MODEL=claude-haiku-5-5     # default (Claude Haiku 5.5, the low-cost model); claude-sonnet-5-5 / claude-opus-5-5 for richer prose
```

Restart `npm run dev`. The sidebar shows **Narrativa IA activa** when it's on.

- Calls happen **server-side only** (`server/ai.ts`); the key never reaches the browser.
- The engine sends structured facts (score, scorers, streak, table position, finances, mood) plus the career memory: active and recently resolved promises, the manager's credibility and the 3-5 most relevant memories, so reports can name who was promised what. Claude never decides results or amounts: it writes text and, in AI dilemmas, picks which effects of a closed catalogue each option carries; the engine applies them with fixed magnitudes.
- Output is JSON-schema constrained, then validated against the facts: wrong shape, oversized text, a scoreline that differs from the real one, any figure the engine did not provide, or a proper name (two or more capitalised words) that is not in the facts gets the text rejected.
- Every text is first written by the local narrator (`src/game/narrative.ts`), and the AI version replaces it when a valid response arrives. With no key, an invalid key, a refusal, a timeout or a usage limit, the game keeps the local text. When a text is rejected, the server logs the reason.
- In decision events the AI also rewrites the option labels and descriptions. Ids and effects stay the engine's, and the rewritten options are only used if there is the same number of them and they pass the same checks.
- **AI dilemmas.** With a key, `/api/dilemma` invents new decision events from the career facts and a per-matchday prompt (topic and protagonist) that keeps them varied. Each option can only use effects from a closed catalogue with fixed magnitudes (`src/game/dilemmas.ts`): dressing room, fans, board, cash, form, fitness, the manager's word and the morale of one named player. Every option needs at least one effect in favour and one against. The save keeps up to two validated dilemmas in reserve; the client asks for a new one when the reserve is empty (at most one request per matchday). The reserve is emptied when the manager changes club or a new season starts, because those dilemmas were written for another context. The engine draws it like any other event, applies the effects deterministically and never uses AI dilemmas in the daily challenge.
- Verified against the real API (Claude Haiku 5.5) and against a mocked Anthropic endpoint (`tests/ai.test.ts`, `tests/server.test.ts`).

### Privacy

There are no accounts. The career, achievements and preferences live in the browser (`localStorage`). With AI narrative on, the server sends Anthropic the structured facts of each text, which include fictional club and player names and the manager name the player typed; nothing else is collected. The game says so in the press seal and in «Ajustes y copia».

### Usage limits and cost controls

`/api/narrative` and `/api/dilemma` (`server/app.ts`, `server/limits.ts`) reject cross-site requests (403) and oversized or malformed facts (400). It also enforces three in-memory sliding-window limits. When one is exceeded it answers `429` with `Retry-After`; the client then stops asking for a while and keeps the local texts.

| Variable | Default | Meaning |
|---|---|---|
| `AI_LIMIT_IP_HOUR` | 60 | HTTP requests per IP per hour (cache hits count too) |
| `AI_LIMIT_CAREER_DAY` | 80 | Real model calls per career per day |
| `AI_LIMIT_IP_DAY` | 150 | Real model calls per IP per day (the career id comes from the client, so this is the per-user cap that cannot be bypassed by changing it) |
| `AI_LIMIT_DAY` | 400 | Real model calls per day across the whole server (cost ceiling) |
| `HSTS` | 0 | Set to `1` when the site is served over HTTPS: adds Strict-Transport-Security in production |
| `TRUST_PROXY` | 0 | Set to `1` only behind a reverse proxy, so the IP limit sees the client IP instead of the proxy's |

Cache hits and requests already in flight don't spend model budget. Token usage per call is logged to the server console. The limits live in process memory, so they reset on restart and aren't shared between instances (a multi-instance deployment needs a shared store). The origin check stops other websites from using the endpoint from a browser, but it is not authentication: scripts can call it, which is why the per-IP and global caps exist. In production (`npm start`) the server also sends a Content-Security-Policy, `X-Frame-Options: DENY` and a Permissions-Policy.

## Competitions

- **Three divisions («Del barro a la gloria»).** Primera Meridional (club levels 61-74), Segunda de Plata (61-67) and Tercera Regional (53-60, budgets of 0.9-2.5 M€), ten clubs each, all on the same 18 matchdays. Two go up and two go down at each frontier, keeping their squads. The divisions the user is not in are simulated with a light, deterministic model. Finishing in the bottom two of Tercera means an immediate sacking.
- **Copa Meridional.** All thirty clubs, single-leg ties: a round of 32 (the two strongest get a bye), then round of 16, quarters, semis and a neutral-venue final. Draws go to penalties.
- **Copa Continental.** Finishing in Primera's top four (or starting with Real Montalbán) earns a place against seven foreign clubs (76-84 average): quarters, semis and final.
- Cup ties are played midweek, before the league matchday with the same number, with the same preview, halftime and final screens. The league matchday only advances with the league match. Rounds the user is not in are simulated on their matchday. Each round won pays a prize; winning a cup moves the board and the fans.

## Career

- **Start.** Three random job offers from the chosen division: Tercera (recommended), Segunda or Primera. «Buscar otras 3 ofertas» draws again; the daily challenge keeps its offers fixed by seed.
- **Job market.** Getting sacked only ends the career when your word is below 25 or you finish bottom of Tercera without prestige. Otherwise the «En el paro» screen offers two clubs in trouble; turning both down ends the career. A great season can bring a merit offer from a bigger club at season end, unless the club finishes in the red. A club that has already sacked you in this career won't offer its bench again (unless there is no other candidate). Changing club keeps your word and your history; promises, cash, board, fans and stadium become the new club's.
- **El club.** «El pulso del club» shows the president (mood and board trait), the captain (dressing-room mood and leader) and the stands (atmosphere and idol). Selling or benching the idol costs double with the fans; his goals and his renewal win them back. One office action every six matchdays: a captains' meeting, a club day or asking the board for room (once per season and board).
- **Stadium and training ground.** Three stadium levels (municipal, professional, coliseum) with their own pixel art. One project at a time, each taking several matchdays: stand expansion, a singing section (more home advantage, less VIP gate), boxes (extra income at every home match, harsher fans after home defeats), a youth residence (better intake and a narrower potential range in the market) and a performance centre (less fatigue, fewer minor injuries).

## Replayability

- **Daily challenge.** Each UTC date picks one of five scenarios (rescue a club in crisis, promotion on a shoestring, cup nights, an ageing squad, a season without signings) with its club, rules and a measurable goal (`src/game/daily.ts`). Normal difficulty and no legacy perks, the same for everybody. The result is settled at the end of the first season (or earlier, if sacked); only the first attempt of the day counts and later ones are labelled as such.
- **Manager identity.** Explicit, cumulative criteria over real stats (dynasties, cup specialist, promotions, saving small clubs, keeping your word, eye for talent, journeyman, dealmaker), each shown with its reason (`managerIdentity` in `progression.ts`).
- **Share card.** Season and career endings render a 1080×1350 image from real data (SVG turned into PNG in the browser, no external service): shared with the system share sheet when the browser allows it, saved otherwise. The text summary is still there.

## Memory and continuity

- Memories keep their source (promise, milestone or club change) and the club where they happened. When there is no room, the least relevant today goes first (weight minus three quarters of a point per season), not the oldest; narrative facts take at most five, two per subject.
- Promotions, titles, relegations, cups, sackings, arrivals at a new club and star sales are remembered. Facing a club from the manager's past (one that sacked him or that he coached) becomes a reunion that the match report tells.
- News carry the club they belong to: the front page only leads with the current club, and the newsroom labels older stages.

## Personalities

Each personality does exactly what its card says: a **leader** in the starting XI softens the dressing-room morale hit of a defeat (−2 instead of −3); a **showman** plays better at home and on cup nights; the **calm** player ignores the bench and his ratings barely swing, the **erratic** one swings a lot; the **professional** tires less and recovers faster; the **ambitious** one hates the bench, listens to offers and asks more to renew; the **loyal** one never asks to leave and his morale never sinks below 30; the **hothead** sees many more cards.

## Saves

- The career is saved to `localStorage` after every action, in a versioned envelope (`src/game/save.ts`) with explicit migrations (`src/game/migrations.ts`). Old v1 saves are migrated and the original key is left untouched.
- An unreadable or newer-version save is never deleted: a copy goes to quarantine and a recovery screen offers download, backup restore or import.
- A revision counter stops a stale tab from overwriting newer progress. The stale tab stops saving and offers to load the latest version.
- A match paused at halftime is part of the save: reloading the page returns to the halftime decision, never to a new kickoff.
- Schema v5 (two divisions and cups): a v4 save gets a Segunda built from the clubs outside the league, with plausible results for the matchdays already played; cup draws start the following season.
- Schema v6 (three divisions and job market): a v5 save gets a Tercera with plausible results for the matchdays already played, and its stadium level, idol and office cooldown are set deterministically.
- Starting a new career asks for confirmation and keeps a backup that the start screen can restore. Saves can be exported and imported as JSON.

## Architecture

```
src/game/      pure TypeScript engine, no UI
  types.ts       domain model (Player, Club, Fixture, MatchResult, LiveMatch, Career, GameEvent…)
  sim.ts         minute-by-minute match engine, resumable at halftime (approach matchups, late fade, subs, position swaps, team talks)
  team.ts        formations, approaches and matchups, positional penalties, team strength, auto-lineup
  league.ts      fixtures per division, tables (always derived from results), next match (cup tie or league), objectives per division
  cups.ts        cup brackets: draws, rounds, penalties, prizes and the user's run
  career.ts      career creation, kickoff/resume of the user's match, quick sim, matchday consequences
  season.ts      end of season, development, contracts, AI transfer windows, objectives, youth intake
  transfers.ts   market generation, buy/haggle/sell, incoming offers and counteroffers, renewals
  jobs.ts        sackings, emergency and merit offers, changing club
  club.ts        idol, office actions, stadium levels and projects
  events.ts      25 decision events (dressing room, board and money, press and referees, cups) with several wordings each, plus AI dilemmas; events already seen this season are drawn less often; choices are re-validated live and change real state
  dilemmas.ts    closed effect catalogue and validator for AI dilemmas (shared by the engine and the server)
  progression.ts season challenges, achievements, legacy perks
  narrative.ts   local contextual narrator (fallback)
  migrations.ts  save schema, migrations and structural validation
  save.ts        localStorage persistence, quarantine, backup, revision check, meta
src/ui/        React screens (+ ErrorBoundary, recovery screen)
  art.tsx        deterministic pixel art: portraits, crests, kits, stadium, top-down pitch, trading card
src/styles.css design tokens: night palette everywhere; paper and ink only for printed objects (.cromo, .npc)
server/        Express: /api/status, /api/narrative (Claude) with limits, serves the client
tests/         vitest
scripts/       balance.ts (balance report), fastforward.ts (prints an advanced save as JSON)
```

Achievements and legacy points persist across careers.

## Visual identity («Cromo y Portada»)

- «Edición nocturna»: the whole interface lives on the night stadium palette (`#131A16` background, `#19231E`/`#1E2923` surfaces) with warm cream ink (`#EFE8D8`) and stone (`#A39E93`) for secondary text, all AA. Printed objects (stickers, NPC portraits, stamps, the TV score) keep paper and ink; `.cromo`/`.npc` restore that palette locally. Crests get a one-pixel cream outline so they read on dark.
- Fonts (Google Fonts, self-hosted through `@fontsource`, Latin subset): Big Shoulders Display for headlines, scores and shirt numbers, Newsreader for reports and quotes, Archivo for the UI, JetBrains Mono for figures and the clock. Nothing is fetched from third parties at runtime.
- Every portrait, crest and kit comes from a seed (player ID, club ID, or club + role for NPCs), so a reload never changes a face. The broadcast pitch is also derived from the match itself: ball and team blocks are a pure function of the events.
- Animations respect `prefers-reduced-motion`.
