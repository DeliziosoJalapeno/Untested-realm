// Meta Lab command line.
//
//   npm run meta -- sync [--source sorcerycard,articles] [--pages 12] [--since 2026-06-01] [--refresh] [--offline]
//   npm run meta -- import <file.json|results.csv|pairings.csv> [...more files]
//   npm run meta -- report [--as-of 2026-11-30] [--out packages/meta/out] [--half-life 28] [--json]
//   npm run meta -- sim [--top 8] [--games 8] [--seed 1] [--jobs N]   engine self-play between top archetypes
//   npm run meta -- status
//
// The store lives in packages/meta/data/store.json; reports go to packages/meta/out/ (brief.md,
// dashboard.html, report.json).
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { loadConfig, today } from './config'
import { loadStore, saveStore, upsert, zeroStats, DEFAULT_STORE } from './store'
import { syncSorcerycard, SOURCE as SC } from './sources/sorcerycard'
import { syncArticles } from './sources/articles'
import { importFile } from './sources/manual'
import { fetchDeckLink } from './sources/decklinks'
import { setOffline } from './util/http'
import { buildReport } from './report/build'
import { renderMarkdown } from './report/markdown'
import { renderHtml } from './report/html'

const argv = process.argv.slice(2)
const cmd = argv[0]
const flag = (name: string) => argv.includes(`--${name}`)
const opt = (name: string, dflt?: string) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt
}
const VALUE_OPTS = new Set(['source', 'pages', 'since', 'store', 'as-of', 'out', 'half-life', 'window', 'top', 'games', 'seed', 'jobs', 'part'])
const positional = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && VALUE_OPTS.has(all[i - 1].replace(/^--/, ''))))
const log = (m: string) => console.log(m)
const storePath = opt('store', DEFAULT_STORE)!

async function sync() {
  if (flag('offline')) setOffline(true)
  const cfg = loadConfig()
  const store = loadStore(storePath)
  const sources = (opt('source', 'sorcerycard,articles') ?? '').split(',')
  const stats = zeroStats()
  const now = new Date().toISOString()
  if (sources.includes('sorcerycard')) {
    log('sorcerycard.io tournaments…')
    const known = new Set(Object.values(store.events).filter((e) => e.source === SC).map((e) => e.id))
    const r = await syncSorcerycard({ maxPages: Number(opt('pages', '12')), since: opt('since'), refresh: flag('refresh'), knownEventIds: known, tierRules: cfg.tierRules, log,
      onPage: (page) => { upsert(store, page, stats); saveStore(store, storePath) } })
    store.sources[SC] = { ...store.sources[SC], lastSync: now, note: `${r.events.length} events / ${r.entries.length} decks this run` }
    for (const e of r.errors) console.warn('  ! ' + e)
  }
  if (sources.includes('articles')) {
    log('articles…')
    const r = await syncArticles(cfg.articles ?? {}, { since: opt('since'), known: new Set(Object.keys(store.articles)), log })
    upsert(store, { articles: r.articles }, stats)
    store.sources.articles = { lastSync: now, note: `${r.articles.length} new this run` }
    for (const e of r.errors) console.warn('  ! ' + e)
  }
  saveStore(store, storePath)
  log(`+${stats.events} events, +${stats.entries} decks, +${stats.articles} articles → ${storePath}`)
}

async function importCmd() {
  const store = loadStore(storePath)
  const stats = zeroStats()
  for (const f of positional) {
    const imp = importFile(resolve(f))
    for (const { entryId, url } of imp.pendingLinks) {
      const e = imp.entries.find((x) => x.id === entryId)!
      try { e.deck = { ...(await fetchDeckLink(url)), name: e.deck.name } } catch (err) { imp.warnings.push(`${e.player}: ${(err as Error).message}`) }
    }
    // a pairings file references entries from an earlier results import: keep their decks
    for (const ev of imp.events) if (store.events[ev.id]) Object.assign(ev, { ...store.events[ev.id], ...Object.fromEntries(Object.entries(ev).filter(([, v]) => v !== undefined)) })
    const entries = imp.entries.filter((e) => !(store.entries[e.id] && !e.deck.avatar))
    upsert(store, { events: imp.events, entries, matches: imp.matches }, stats)
    for (const w of imp.warnings) console.warn(`  ! ${f}: ${w}`)
  }
  store.sources.manual = { lastSync: new Date().toISOString() }
  saveStore(store, storePath)
  log(`+${stats.events} events, +${stats.entries} decks, +${stats.matches} matches`)
}

function report() {
  const cfg = loadConfig({
    ...(opt('half-life') ? { halfLifeDays: Number(opt('half-life')) } : {}),
    ...(opt('window') ? { windowDays: Number(opt('window')) } : {}),
  })
  const asOf = opt('as-of', cfg.asOf ?? today())!
  const store = loadStore(storePath)
  const r = buildReport(store, cfg, asOf)
  const out = resolve(opt('out', resolve(import.meta.dirname, '../out'))!)
  mkdirSync(out, { recursive: true })
  writeFileSync(resolve(out, 'report.json'), JSON.stringify(r, null, 1))
  writeFileSync(resolve(out, 'brief.md'), renderMarkdown(r))
  writeFileSync(resolve(out, 'dashboard.html'), renderHtml(r))
  for (const w of r.warnings) console.warn('! ' + w)
  if (flag('json')) { console.log(JSON.stringify(r)); return }
  log(renderMarkdown(r).split('\n').slice(0, 60).join('\n'))
  log(`\n→ ${out}/brief.md, dashboard.html, report.json`)
}

function status() {
  const s = loadStore(storePath)
  const ev = Object.values(s.events)
  const dates = ev.map((e) => e.date).sort()
  log(`store: ${storePath}`)
  log(`events ${ev.length} (${dates[0] ?? '-'} → ${dates.at(-1) ?? '-'}), decks ${Object.keys(s.entries).length}, matches ${Object.keys(s.matches).length}, articles ${Object.keys(s.articles).length}`)
  const tiers: Record<string, number> = {}
  for (const e of ev) tiers[e.tier] = (tiers[e.tier] ?? 0) + 1
  log(`by tier: ${Object.entries(tiers).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  for (const [k, v] of Object.entries(s.sources)) log(`  ${k}: last sync ${v.lastSync ?? 'never'}${v.note ? ` — ${v.note}` : ''}`)
}

async function sim() {
  const { runSim, simEvent } = await import('./sources/sim')
  const store = loadStore(storePath)
  const cfg = loadConfig()
  const asOf = opt('as-of', today())!
  const o = { top: Number(opt('top', '8')), games: Number(opt('games', '8')), seed: Number(opt('seed', '1')) }
  const part = opt('part')
  if (part) {
    // a child job: print each finished pairing as one JSON line for the parent to collect
    const [i, n] = part.split('/').map(Number)
    runSim(store, cfg, asOf, { ...o, part: { i, n }, log: () => {}, onMatch: (m) => console.log('MATCH ' + JSON.stringify(m)) })
    return
  }
  const jobs = Math.max(1, Number(opt('jobs', String(Math.max(1, availableParallelism() - 1)))))
  store.events[`sim:${asOf}`] = simEvent(asOf)
  let added = 0
  const save = (m: import('./types').MetaMatch) => { store.matches[m.id] = m; added++; saveStore(store, storePath) }
  if (jobs === 1) runSim(store, cfg, asOf, { ...o, log, onMatch: save })
  else {
    const self = resolve(import.meta.dirname, 'cli.ts')
    await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise<void>((done, fail) => {
      const args = ['--import', 'tsx', self, 'sim', '--part', `${i}/${jobs}`, '--top', String(o.top), '--games', String(o.games), '--seed', String(o.seed), '--as-of', asOf, '--store', storePath]
      const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] })
      let buf = ''
      child.stdout.on('data', (d: Buffer) => {
        buf += d.toString()
        let k
        while ((k = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, k); buf = buf.slice(k + 1)
          if (!line.startsWith('MATCH ')) continue
          const m = JSON.parse(line.slice(6))
          save(m)
          log(`  [${added}] ${m.a.split('#').pop()} vs ${m.b.split('#').pop()}: ${m.games.a}-${m.games.b}${m.games.draws ? '-' + m.games.draws : ''}  (${m.id.split('~').slice(1, 3).join(' vs ')})`)
        }
      })
      child.on('exit', (c) => (c === 0 ? done() : fail(new Error(`sim job ${i} exited ${c}`))))
    })))
  }
  log(`+${added} simulated pairings`)
}

const commands: Record<string, () => unknown> = { sync, import: importCmd, report, status, sim }
if (!commands[cmd]) {
  console.log('usage: npm run meta -- <sync|import|report|sim|status> [options]   (see packages/meta/README.md)')
  process.exit(cmd ? 1 : 0)
}
Promise.resolve(commands[cmd]()).catch((e) => { console.error(e); process.exit(1) })
