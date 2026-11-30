// A JSON-file store. The whole metagame — a few thousand decklists — fits comfortably in memory, and a
// sorted JSON file diffs cleanly in git, so a daily sync shows up as a readable commit ("+3 events,
// +24 decks") instead of a binary database blob.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { MetaArticle, MetaEntry, MetaEvent, MetaMatch, MetaStore } from './types'

export const DEFAULT_STORE = resolve(import.meta.dirname, '../data/store.json')

export function emptyStore(): MetaStore {
  return { version: 1, events: {}, entries: {}, matches: {}, articles: {}, sources: {} }
}

export function loadStore(path = DEFAULT_STORE): MetaStore {
  if (!existsSync(path)) return emptyStore()
  const s = JSON.parse(readFileSync(path, 'utf8')) as MetaStore
  return { ...emptyStore(), ...s }
}

const sortKeys = <T>(o: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

export function saveStore(store: MetaStore, path = DEFAULT_STORE): void {
  mkdirSync(dirname(path), { recursive: true })
  const out: MetaStore = {
    version: 1,
    sources: sortKeys(store.sources),
    events: sortKeys(store.events),
    entries: sortKeys(store.entries),
    matches: sortKeys(store.matches),
    articles: sortKeys(store.articles),
  }
  writeFileSync(path, JSON.stringify(out, null, 1) + '\n')
}

export interface UpsertStats { events: number; entries: number; matches: number; articles: number }
export const zeroStats = (): UpsertStats => ({ events: 0, entries: 0, matches: 0, articles: 0 })

/** Insert or replace records; counts only records that are new. */
export function upsert(
  store: MetaStore,
  data: { events?: MetaEvent[]; entries?: MetaEntry[]; matches?: MetaMatch[]; articles?: MetaArticle[] },
  stats: UpsertStats = zeroStats(),
): UpsertStats {
  for (const e of data.events ?? []) { if (!store.events[e.id]) stats.events++; store.events[e.id] = { ...store.events[e.id], ...e } }
  for (const e of data.entries ?? []) { if (!store.entries[e.id]) stats.entries++; store.entries[e.id] = e }
  for (const m of data.matches ?? []) { if (!store.matches[m.id]) stats.matches++; store.matches[m.id] = m }
  for (const a of data.articles ?? []) { if (!store.articles[a.id]) stats.articles++; store.articles[a.id] = a }
  return stats
}

export function entriesByEvent(store: MetaStore): Map<string, MetaEntry[]> {
  const m = new Map<string, MetaEntry[]>()
  for (const e of Object.values(store.entries)) {
    const list = m.get(e.eventId) ?? []
    list.push(e)
    m.set(e.eventId, list)
  }
  return m
}
