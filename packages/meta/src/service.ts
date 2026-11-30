// Meta Lab as a long-running service, for the game server (packages/server/src/metaLab.ts) to host the
// Meta Lab tab of Realmforge. It keeps the store in memory, serves the report as cached JSON, refreshes
// from the online sources when the data is more than a day old, and prices a single deck against the
// projected field.
//
// Data starts from the snapshot committed in packages/meta/data/store.json, and new results are merged
// over it. The refresh is triggered by requests, not a timer: a host that sleeps when idle (Render's free
// plan) never fires a timer, but it does wake for the first visitor.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadConfig, today, type MetaConfig } from './config'
import { buildReport, type Report } from './report/build'
import { classifyDeck } from './analysis/archetypes'
import { DEFAULT_STORE, emptyStore, loadStore, upsert } from './store'
import { syncStore } from './sync'
import type { DeckList, MetaStore } from './types'

export interface MetaServiceOptions {
  /** the committed snapshot to start from */
  baseStore?: string
  /** where refreshed data is kept between restarts (optional; a read-only disk just means re-syncing) */
  persistPath?: string
  /** refresh from the online sources when the newest sync is older than this */
  staleHours?: number
  /** pull from the online sources at all */
  sync?: boolean
  log?: (m: string) => void
}

export interface MetaStatus {
  asOf: string | null
  lastSync: string | null
  syncing: boolean
  lastError: string | null
  lastResult: string | null
  events: number
  decks: number
  syncEnabled: boolean
}

export class MetaService {
  private store: MetaStore = emptyStore()
  private cfg: MetaConfig = loadConfig()
  private report: Report | null = null
  private json = ''
  private etag = ''
  private builtFor = ''
  private syncing: Promise<void> | null = null
  private lastError: string | null = null
  private lastResult: string | null = null
  private opts: Required<Omit<MetaServiceOptions, 'persistPath'>> & { persistPath?: string }

  constructor(opts: MetaServiceOptions = {}) {
    this.opts = { baseStore: DEFAULT_STORE, staleHours: 20, sync: true, log: () => {}, ...opts }
    this.load()
  }

  private load() {
    this.store = loadStore(this.opts.baseStore)
    const p = this.opts.persistPath
    if (p && existsSync(p)) {
      try {
        // newer results kept from an earlier run go on top of the committed snapshot
        const kept = JSON.parse(readFileSync(p, 'utf8')) as MetaStore
        upsert(this.store, { events: Object.values(kept.events ?? {}), entries: Object.values(kept.entries ?? {}), matches: Object.values(kept.matches ?? {}), articles: Object.values(kept.articles ?? {}) })
        for (const [k, v] of Object.entries(kept.sources ?? {})) {
          const mine = this.store.sources[k]?.lastSync ?? ''
          if ((v.lastSync ?? '') > mine) this.store.sources[k] = v
        }
      } catch (e) { this.opts.log(`[meta] ignoring unreadable ${p}: ${(e as Error).message}`) }
    }
  }

  private persist() {
    const p = this.opts.persistPath
    if (!p) return
    try { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(this.store)) } catch (e) { this.opts.log(`[meta] could not keep the store at ${p}: ${(e as Error).message}`) }
  }

  private rebuild() {
    const asOf = today()
    this.report = buildReport(this.store, this.cfg, asOf)
    this.json = JSON.stringify(this.report)
    this.etag = `"${asOf}-${Object.keys(this.store.entries).length}-${Object.keys(this.store.matches).length}-${this.json.length}"`
    this.builtFor = asOf
  }

  /** The report as JSON (rebuilt once a day, and after each refresh). Starts a refresh when data is stale. */
  current(): { json: string; etag: string } {
    if (!this.report || this.builtFor !== today()) this.rebuild()
    this.refreshIfStale()
    return { json: this.json, etag: this.etag }
  }

  lastSync(): string | null {
    const s = this.store.sources.sorcerycard?.lastSync
    return typeof s === 'string' ? s : null
  }

  status(): MetaStatus {
    return {
      asOf: this.report?.asOf ?? null, lastSync: this.lastSync(), syncing: !!this.syncing, lastError: this.lastError, lastResult: this.lastResult,
      events: Object.keys(this.store.events).length, decks: Object.keys(this.store.entries).length, syncEnabled: this.opts.sync,
    }
  }

  refreshIfStale(force = false): boolean {
    if (!this.opts.sync || this.syncing) return false
    const last = this.lastSync()
    if (!force && last && Date.now() - Date.parse(last) < this.opts.staleHours * 3600_000) return false
    const since = new Date(Date.now() - this.cfg.windowDays * 86400_000).toISOString().slice(0, 10)
    this.opts.log('[meta] refreshing tournament data…')
    this.syncing = syncStore(this.store, this.cfg, { since, pages: 6, log: () => {}, warn: (m) => this.opts.log(`[meta] ${m}`) })
      .then((r) => {
        this.lastResult = `+${r.events} events, +${r.entries} decks, +${r.articles} articles${r.errors ? `, ${r.errors} errors` : ''}`
        this.lastError = null
        this.opts.log(`[meta] refresh done: ${this.lastResult}`)
        this.rebuild()
        this.persist()
      })
      .catch((e) => { this.lastError = String((e as Error)?.message ?? e); this.opts.log(`[meta] refresh failed: ${this.lastError}`) })
      .finally(() => { this.syncing = null })
    return true
  }

  /** Price one deck against the projected field: its archetype, expected win rate, testing plan and
   *  the threats it is short of answers for. */
  evaluate(deck: DeckList) {
    const name = (deck.name || 'Your deck').slice(0, 80)
    const r = buildReport(this.store, { ...this.cfg, candidates: [{ name, deck }] }, today(), new Map([[name, deck]]))
    const prep = r.prep[0]
    const cls = classifyDeck(deck)
    const row = r.archetypes.find((a) => a.key === cls.key)
    return {
      name, archetype: cls.name, elements: cls.elements,
      inField: row ? { projected: row.projected, lists: row.entries, wins: row.wins } : null,
      ev: prep?.ev ?? null, evidence: prep?.evidence ?? 0,
      testing: prep?.testing ?? [], exposure: prep?.exposure ?? [], suggestions: prep?.suggestions ?? [],
      warnings: r.warnings,
    }
  }
}
