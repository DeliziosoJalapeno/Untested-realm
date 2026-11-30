// One sync pass over the online sources, shared by the CLI (`npm run meta -- sync`) and the game server
// (packages/server/src/metaLab.ts), so both pull data the same way.
import type { MetaConfig } from './config'
import { syncArticles } from './sources/articles'
import { syncSorcerycard, SOURCE as SC } from './sources/sorcerycard'
import { upsert, zeroStats, type UpsertStats } from './store'
import type { MetaStore } from './types'

export interface SyncOptions {
  sources?: ('sorcerycard' | 'articles')[]
  pages?: number
  since?: string
  refresh?: boolean
  log?: (m: string) => void
  warn?: (m: string) => void
  /** called whenever the store has new data worth saving */
  save?: (store: MetaStore) => void
}

export async function syncStore(store: MetaStore, cfg: MetaConfig, opts: SyncOptions = {}): Promise<UpsertStats & { errors: number }> {
  const { sources = ['sorcerycard', 'articles'], log = () => {}, warn = () => {}, save = () => {} } = opts
  const stats = zeroStats()
  let errors = 0
  const now = new Date().toISOString()
  if (sources.includes('sorcerycard')) {
    log('sorcerycard.io tournaments…')
    const known = new Set(Object.values(store.events).filter((e) => e.source === SC).map((e) => e.id))
    const r = await syncSorcerycard({
      maxPages: opts.pages ?? 12, since: opts.since, refresh: opts.refresh, knownEventIds: known, tierRules: cfg.tierRules, log,
      onPage: (page) => { upsert(store, page, stats); save(store) },
    })
    store.sources[SC] = { ...store.sources[SC], lastSync: now, note: `${r.events.length} events / ${r.entries.length} decks this run` }
    for (const e of r.errors) warn(e)
    errors += r.errors.length
  }
  if (sources.includes('articles')) {
    log('articles…')
    const r = await syncArticles(cfg.articles ?? {}, { since: opts.since, known: new Set(Object.keys(store.articles)), log })
    upsert(store, { articles: r.articles }, stats)
    store.sources.articles = { lastSync: now, note: `${r.articles.length} new this run` }
    for (const e of r.errors) warn(e)
    errors += r.errors.length
  }
  save(store)
  return { ...stats, errors }
}
