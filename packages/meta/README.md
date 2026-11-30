# Meta Lab — metagame analysis for Sorcery: Contested Realm

Meta Lab pulls tournament results, decklists, online play statistics and articles into one store. From
that it works out what the field at the next big event will look like, where that field is weak, and how
the team should split its testing hours.

```bash
npm run meta -- sync                 # pull new events, decklists and articles (incremental, polite, cached)
npm run meta -- import my-local.json # add an event by hand: a 6-player local, a teammate's notes, testing logs
npm run meta -- report               # write packages/meta/out/{brief.md, dashboard.html, report.json}
npm run meta -- sim --top 8 --games 4  # optional: engine self-play to price matchups nobody has logged
npm run meta -- status
npm run test:meta
```

A GitHub Actions workflow (`.github/workflows/meta-sync.yml`) runs `sync` + `report` daily and commits the
store and the report to the `meta-data` branch (never `main`, so the game doesn't redeploy).

## In Realmforge

Meta Lab is also a tab of the site: **📊 Meta Lab** on the home screen, or directly at `/meta` (sub-tabs
`/meta#matchups`, `#cards`, `#prep`, `#events`), so a team can keep it open in its own browser tab. The game
server hosts it (`packages/server/src/metaLab.ts`, using `MetaService` from `src/service.ts`):

| Endpoint | What it does |
|---|---|
| `GET /api/meta/report` | The full report as JSON (gzip, ETag). Rebuilt daily and after each refresh. |
| `GET /api/meta/status` | When the data was last refreshed, and whether a refresh is running. |
| `POST /api/meta/evaluate` | `{ deck }`: that deck priced against the projected field, with its testing plan and the threats it lacks answers for. Prep uses it for your saved decks. |
| `POST /api/meta/refresh` | Admins only: pull new results now. |
| `POST /api/meta/classify` | `{ decks }`: each deck's archetype name. The testing log groups games by it. |
| `GET/PUT /api/testing-log` | Signed in: your testing log. PUT merges your device's copy in (union by game id, newest edit wins, deletions kept) and returns the merged log. |

**Testing tab** (`/meta#testing`). This is your preparation plan and the log of what you've tested with and
against:
- **Focus decks:** a primary, a secondary and an experiment. A suggested set is offered.
- **The plan:** learn the lists, gauntlet the primary against Meta Lab's testing priorities, screen the
  others, then decide. Each deck shows game targets, progress, and a park/keep gate for the experiment.
- **Logging:** a form for paper, online, PSO or other games. Constructed games against the computer in
  Realmforge are logged automatically (this can be turned off; sealed practice and lessons are skipped).
- **Results:** a with × against record matrix and a by-deck table with 95% ranges. Each matchup's
  "blended" estimate mixes your games with Meta Lab's, which counts as 6 games.
- **History** with delete, and CSV export.

The log lives in the browser and, when you're signed in, on your account. A server that loses its database
(Render's free plan) gets your games back from the browser copy on your next visit.

The server starts from the committed snapshot (`data/store.json`). When the newest sync is more than 20
hours old, the next visit starts a background refresh from sorcerycard.io. A host that sleeps when idle
(Render's free plan) never fires timers, but it does wake for the first visitor. Settings:
`META_LAB_SYNC=on|off` (default on in production), `META_LAB_STORE` (where refreshed data is kept
between restarts; default is next to `SORCERY_DB`), and `META_CACHE_DIR` (the HTTP cache; default is the
OS temp folder), and `META_LAB_PSO_URL` (where to look for a newer `psoStats.json`; default is `main` on
GitHub, and `off` means disk only). Engine self-play and manual imports stay CLI jobs. Commit the store after running them and
the site picks them up on its next deploy.

## Sources

| Source | What it gives | How |
|---|---|---|
| **sorcerycard.io** tournament results | Premier, regional, local and online events with player counts and the full decklist of each reported finisher (usually the top 8) | Scrapes `/tournaments` (listing), event pages and the JSON embedded in each deck page. Robots.txt allows it. One request at a time with a gap, and decks are cached forever. |
| **Play Sorcery Online** | Avatar and element shares and win rates over ~30k online games, plus per-card "drawn vs not drawn" impact | Meta Lab never calls PSO. It ingests `packages/shared/src/cards/psoStats.json`, which Realmforge's own PSO key and workflow produce. The site keeps the newest release it can see: the bundled copy, the file on disk, and `main`'s copy on GitHub, checked every 30 minutes with an ETag. A release the workflow commits reaches the Meta Lab tab without a redeploy. |
| **Manual imports** | Small events nobody publishes (under 10 players), full standings, **round-by-round pairings**, and the team's testing logs | JSON or CSV files (see `examples/`). Decks can be sorcerytcg.com or sorcerycard.io links, text lists or file paths. |
| **Articles** | Which avatars and cards players are writing about, as a leading indicator | sorcerycard.io articles (sitemap) plus any RSS/Atom feeds and pages listed in `config/sources.json`. |
| **Engine self-play** | A rough price for matchups nobody has logged | The repo's bots play each top archetype's best list against the others. These games are weighted low. |

The official event system (sorcerytcg.com/events) lists sanctioned events from social to regional and
would be the best source for small events. Its results pages weren't public when this was written, so
it isn't scraped. When standings become public, add an adapter next to `sources/sorcerycard.ts` that returns
the same `MetaEvent` / `MetaEntry` / `MetaMatch` records.

## How the numbers are built

**Archetypes.** An archetype is Avatar + elements (`Fire Necromancer`, `Air/Water Necromancer`). That
matches how sorcerycard.io and PSO group decks, so their numbers line up with ours. Elements come from
threshold pips in the spellbook, and splash sites don't change a deck's identity. Each archetype's
lists are clustered into variants by spellbook similarity. To name a specific build, add a rule to
`config/archetypes.json`, e.g. `{"name": "Bone Tide", "avatar": "Necromancer", "requires": ["Bone Jumble"]}`.

**Weighting.** Each decklist counts for `recency × tier × size`. Recency halves every `halfLifeDays` (28).
Tier runs premier 1.6, regional 1.0, local 0.6, online 0.45, social 0.2. Size is log2 of the player count,
so a top 8 at 120 players says more than one at 10.

**Presence vs performance.** These are kept apart because the data is biased: top-8-only reports show
what *made top 8*, not what was *played*.
- *Top-cut share*: weighted share of reported decks.
- *Points share*: weighted share of placement points (8 for a win, 6 for second, 4 for top 4, 2 for top 8, 1 for top 16).
  If points share is above top-cut share, the deck wins the top cuts it reaches.
- *Field share*: share in events with full standings. Small locals usually report everyone, which is why
  importing them matters.
- *Strength*: win rate against an average field. It comes from logged matches and records, shrunk toward
  a prior built from PSO's win rate (counted at half its distance from 50%) and finish scores.

**Projected field.** The projection blends top-cut presence, full-field presence and PSO share
(`config.projection`). It then tilts toward archetypes whose recent share is rising (momentum, capped)
and toward avatars getting article buzz.

**Matchups.** Matchups come from tournament pairings (weight 1), testing logs (0.6) and self-play
(0.25 per game). Each cell is shrunk toward the log5 estimate from the two archetypes' strengths, using 6
pseudo-games. The dashboard marks estimated cells, and *evidence coverage* says how much of the field's
EV rests on real games.

**Holes.** These are the actionable findings:
- *Field weakness*: a threat axis that much of the field presents while much of the field lacks answers.
  The axes are artifacts, auras, airborne, evasion, go-wide, big minions, recursion and burn.
- *Open lane*: a threat almost nobody presents and almost nobody answers.
- *Sleeper deck*: an archetype that wins online and is nearly absent from tournaments.
- *Overperformer / hype trap*: points share well above or well below top-cut share.
- *Counter-pick*: a lightly played deck that is favoured against the top of the field.
- *Sleeper card*: a card with high PSO impact and low tournament adoption.
- *Rising tech*: a card whose adoption is jumping this month.

Threat and answer roles come from the card database and mechanic tags (`src/cards.ts`). Fix any card's
roles in `config/roles.json`.

**Staleness.** When the newest tournament result is more than `staleAfterDays` old (21), or the PSO release
is more than `psoStaleAfterDays` old (21), the report carries a warning. The brief, the dashboard and the
site's Meta Lab tab all show it, and `report.freshness` has the numbers.

**Preparation plan.** Testing hours for each candidate deck are split by `share × uncertainty` of each
matchup, so time goes where a result would change the decision. If the deck is light on answers to a
threat the field brings, the plan suggests answer cards in its own elements.

## Team setup

`config/team.json`:

```json
{
  "targetEvent": { "name": "Pro Tour ...", "date": "2027-01-15" },
  "halfLifeDays": 28,
  "testingHours": 40,
  "candidates": [
    { "name": "Our Fire Necro", "deck": "decks/our-necro.txt" },
    { "name": "Archimago brew", "deck": "decks/archimago.json" }
  ]
}
```

Log practice games as a `"tier": "testing"` event (see `examples/testing-log.json`). They feed the
matchup matrix and are left out of field presence.

## Layout

```
src/types.ts          the normalized model (events, entries, matches, articles)
src/store.ts          JSON store (data/store.json), diff-friendly
src/sources/          sorcerycard, manual (JSON/CSV/text decks), decklinks, articles, pso, sim, tiers
src/cards.ts          element identity and threat/answer roles
src/analysis/         archetypes, meta (weighting + projection), matchups, cardTrends, holes, prep
src/report/           build (report.json), markdown (brief), html (dashboard)
config/               team, sources, archetypes, roles
examples/             import templates
```

Data credits: Play Sorcery Online (playsorceryonline.com) and sorcerycard.io. Card names and text are
© Erik's Curiosa Limited.
