# MÍSTER — football management roguelike

Browser football-management game (UI in Spanish) with a real match engine, consequential decisions, multi-season careers, achievements with a meta-progression layer, and AI-written press coverage grounded in engine facts.

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (Express + Vite, one process)
npm test           # engine, saves, transactions, events, halftime, AI layer and server limits
npm run typecheck
npm run build && npm start   # production build served by the same server
```

Requires Node 20.12+ (uses `process.loadEnvFile`).

Balance report over many seeds (takes several minutes):

```bash
npx tsx scripts/balance.ts 24 3   # seeds, seasons
```

## AI narrative (optional)

Copy `.env.example` to `.env` and set:

```
ANTHROPIC_API_KEY=sk-ant-...
AI_MODEL=claude-haiku-5-5     # default (Claude Haiku 5.5, the low-cost model); claude-sonnet-5-5 / claude-opus-5-5 for richer prose
```

Restart `npm run dev`. The sidebar shows **Narrativa IA activa** when it's on.

- Calls happen **server-side only** (`server/ai.ts`); the key never reaches the browser.
- The engine sends structured facts (score, scorers, streak, table position, finances, mood) plus the career memory: active and recently resolved promises, the manager's credibility and the 3-5 most relevant memories, so reports can name who was promised what. Claude only writes text. It never changes game state.
- Output is JSON-schema constrained, then validated against the facts: wrong shape, oversized text, a scoreline that differs from the real one, any figure the engine did not provide, or a proper name (two or more capitalised words) that is not in the facts gets the text rejected.
- Every text is first written by the local narrator (`src/game/narrative.ts`), and the AI version replaces it when a valid response arrives. With no key, an invalid key, a refusal, a timeout or a usage limit, the game keeps the local text.
- Not yet verified against the real API with a key: only against a mocked Anthropic endpoint (`tests/ai.test.ts`, `tests/server.test.ts`).

### Usage limits and cost controls

`/api/narrative` (`server/app.ts`, `server/limits.ts`) rejects cross-site requests (403) and oversized or malformed facts (400). It also enforces three in-memory sliding-window limits. When one is exceeded it answers `429` with `Retry-After`; the client then stops asking for a while and keeps the local texts.

| Variable | Default | Meaning |
|---|---|---|
| `AI_LIMIT_IP_HOUR` | 60 | HTTP requests per IP per hour (cache hits count too) |
| `AI_LIMIT_CAREER_DAY` | 80 | Real model calls per career per day |
| `AI_LIMIT_DAY` | 400 | Real model calls per day across the whole server (cost ceiling) |
| `TRUST_PROXY` | 0 | Set to `1` only behind a reverse proxy, so the IP limit sees the client IP instead of the proxy's |

Cache hits and requests already in flight don't spend model budget. Token usage per call is logged to the server console. The limits live in process memory, so they reset on restart and aren't shared between instances (a multi-instance deployment needs a shared store).

## Competitions

- **Three divisions («Del barro a la gloria»).** Primera Meridional (squads around 70-78), Segunda de Plata (63-69) and Tercera Regional (55-62, budgets of 0.8-2.5 M€), ten clubs each, all on the same 18 matchdays. Two go up and two go down at each frontier, keeping their squads. The divisions the user is not in are simulated with a light, deterministic model. Finishing in the bottom two of Tercera means an immediate sacking.
- **Copa Meridional.** All thirty clubs, single-leg ties: a round of 32 (the two strongest get a bye), then round of 16, quarters, semis and a neutral-venue final. Draws go to penalties.
- **Copa Continental.** Finishing in Primera's top four (or starting with Real Montalbán) earns a place against seven foreign clubs (76-84 average): quarters, semis and final.
- Cup ties are played midweek, before the league matchday with the same number, with the same preview, halftime and final screens. The league matchday only advances with the league match. Rounds the user is not in are simulated on their matchday. Each round won pays a prize; winning a cup moves the board and the fans.

## Career

- **Start.** Three random job offers from the chosen division: Tercera (recommended), Segunda or Primera. «Buscar otras 3 ofertas» draws again; the daily challenge keeps its offers fixed by seed.
- **Job market.** Getting sacked only ends the career when your word is below 25 or you finish bottom of Tercera without prestige. Otherwise the «En el paro» screen offers two clubs in trouble; turning both down ends the career. A great season can bring a merit offer from a bigger club at season end. Changing club keeps your word and your history; promises, cash, board, fans and stadium become the new club's.
- **El club.** «El pulso del club» shows the president (mood and board trait), the captain (dressing-room mood and leader) and the stands (atmosphere and idol). Selling or benching the idol costs double with the fans; his goals and his renewal win them back. One office action every six matchdays: a captains' meeting, a club day or asking the board for room.
- **Stadium and training ground.** Three stadium levels (municipal, professional, coliseum) with their own pixel art. One project at a time, each taking several matchdays: stand expansion, a singing section (more home advantage, less VIP gate), boxes (fixed income, harsher fans after home defeats), a youth residence (better intake and a narrower potential range in the market) and a performance centre (less fatigue, fewer minor injuries).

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
  events.ts      25 decision events (dressing room, board and money, press and referees, cups); choices are re-validated live and change real state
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
