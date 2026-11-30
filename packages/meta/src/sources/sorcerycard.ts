// sorcerycard.io — the community's curated tournament-results database: premier, regional, local and
// online events with the full decklist of every reported finisher.
//   listing:  https://sorcerycard.io/tournaments?page=N   (tier, date, country, results, players)
//   event:    https://sorcerycard.io/tournaments/<name>/<date>   (placement table → deck links)
//   deck:     https://sorcerycard.io/deck/<slug>   (an embedded JSON <script id="deck-show-config">)
// robots.txt allows general crawlers. We fetch one page at a time with a gap, and cache decks and
// finished events for good, so the daily sync only touches the listing and anything new.
import { decodeEntities, elements, scriptById, textOf } from '../util/html'
import { fetchText } from '../util/http'
import { canonical } from '../cards'
import { classifyTier, type TierRules } from './tiers'
import type { DeckList, MetaEntry, MetaEvent } from '../types'

const BASE = 'https://sorcerycard.io'
export const SOURCE = 'sorcerycard'

export interface ListedTournament {
  url: string
  name: string
  date: string
  siteTier: string
  country?: string
  region?: string
  results?: number
  players?: number
}

export function parseListing(html: string): { tournaments: ListedTournament[]; hasNext: boolean } {
  const out: ListedTournament[] = []
  for (const block of elements(html, 'article')) {
    const link = block.match(/<h2[^>]*>\s*<a href="([^"]+\/tournaments\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!link) continue
    const date = block.match(/<time datetime="(\d{4}-\d{2}-\d{2})"/)?.[1]
    if (!date) continue
    const tier = textOf(block.match(/<span class="inline-flex rounded-full[^"]*">([\s\S]*?)<\/span>/)?.[1] ?? '')
    const stat = (label: string) => {
      const m = block.match(new RegExp(`<dt[^>]*>\\s*${label}\\s*</dt>\\s*<dd[^>]*>\\s*([\\d,]+)\\s*</dd>`, 'i'))
      return m ? Number(m[1].replace(/,/g, '')) : undefined
    }
    const loc = block.match(/<div class="mt-1\.5[^"]*">([\s\S]*?)<\/div>/)?.[1]
    const locParts = loc ? elements(loc, 'span').map(textOf).filter((s) => s && s !== '·') : []
    out.push({
      url: decodeEntities(link[1]),
      name: textOf(link[2]),
      date,
      siteTier: tier,
      country: locParts[0],
      region: locParts[1],
      results: stat('Results'),
      players: stat('Players'),
    })
  }
  const hasNext = /href="[^"]*\/tournaments\?[^"]*page=\d+"[^>]*rel="next"|rel="next"[^>]*href="[^"]*\/tournaments\?/.test(html) || /aria-label="Next[^"]*"[^>]*href|href="[^"]*page=\d+"[^>]*>\s*(?:Next|&raquo;|›)/i.test(html)
  return { tournaments: out, hasNext }
}

export interface ResultRow { placement: number; player: string; deckUrl: string; deckName: string; avatar: string; elements: string[] }

export function parseEventPage(html: string): { rows: ResultRow[]; players?: number; title?: string } {
  const table = html.match(/<table[\s\S]*?<\/table>/i)?.[0] ?? ''
  const rows: ResultRow[] = []
  for (const tr of elements(table, 'tr')) {
    const tds = elements(tr, 'td')
    if (tds.length < 4) continue
    const placement = parseInt(textOf(tds[0]), 10)
    const deck = tds[2].match(/<a href="([^"]+\/deck\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!deck || !Number.isFinite(placement)) continue
    const avatar = textOf(tds[3].match(/<span>([\s\S]*?)<\/span>\s*<\/a>/)?.[1] ?? tds[3])
    const els = tds[4] ? [...tds[4].matchAll(/<span>([A-Za-z]+)<\/span>/g)].map((m) => m[1].toLowerCase()) : []
    rows.push({ placement, player: textOf(tds[1]), deckUrl: decodeEntities(deck[1]), deckName: textOf(deck[2]), avatar, elements: els })
  }
  const players = Number(html.match(/(\d+)\s+players/i)?.[1]) || undefined
  return { rows, players, title: textOf(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '') || undefined }
}

interface DeckConfig {
  mainDeck?: string[]
  spellbookDeck?: string[]
  atlasDeck?: string[]
  sideboardDeck?: string[]
  cardData?: Record<string, { name: string; type: string }>
}

/** sorcerycard printing ids look like `got-mazuj_ifrit-b-s` (set, card, finish): recover the card name
 *  for the few cards (sideboard, maybeboard) whose details the page doesn't embed. */
export function nameFromPrintingId(id: string): string {
  const m = id.match(/^[a-z0-9]+-(.+)-[a-z]-[a-z]+$/i)
  return (m ? m[1] : id).replace(/_/g, ' ')
}

/** Parse a sorcerycard.io deck page into our DeckList (sideboard → collection). */
export function parseDeckPage(html: string, fallbackName = 'sorcerycard deck'): DeckList | null {
  const raw = scriptById(html, 'deck-show-config')
  if (!raw) return null
  const cfg = JSON.parse(raw) as DeckConfig
  const data = cfg.cardData ?? {}
  const nameOf = (id: string) => canonical(data[id]?.name ?? nameFromPrintingId(id))
  const typeOf = (id: string) => data[id]?.type
  const count = (ids: string[] | undefined, filter: (id: string) => boolean = () => true) => {
    const o: Record<string, number> = {}
    for (const id of ids ?? []) if (filter(id)) { const n = nameOf(id); o[n] = (o[n] ?? 0) + 1 }
    return o
  }
  const avatarId = (cfg.mainDeck ?? []).find((id) => typeOf(id) === 'Avatar')
  const title = textOf(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '') || fallbackName
  const deck: DeckList = {
    name: title,
    avatar: avatarId ? nameOf(avatarId) : '',
    spellbook: count(cfg.spellbookDeck, (id) => typeOf(id) !== 'Avatar'),
    atlas: count(cfg.atlasDeck),
  }
  const side = count(cfg.sideboardDeck)
  if (Object.keys(side).length) deck.collection = side
  return deck
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function eventIdFromUrl(url: string): string {
  const path = decodeURIComponent(decodeURIComponent(new URL(url).pathname.replace(/^\/tournaments\//, '')))
  return `${SOURCE}:${slug(path)}`
}

export interface SyncOptions {
  maxPages?: number
  since?: string
  tierRules?: TierRules
  log?: (msg: string) => void
  /** re-read event pages even when the event is already stored */
  refresh?: boolean
  knownEventIds?: Set<string>
  /** called after each listing page with what that page added, so a long first sync can save as it goes */
  onPage?: (r: { events: MetaEvent[]; entries: MetaEntry[] }) => void
}

export async function syncSorcerycard(opts: SyncOptions = {}): Promise<{ events: MetaEvent[]; entries: MetaEntry[]; errors: string[] }> {
  const { maxPages = 12, since, log = () => {}, refresh = false, knownEventIds = new Set() } = opts
  const events: MetaEvent[] = []
  const entries: MetaEntry[] = []
  const errors: string[] = []
  const now = new Date().toISOString()
  let stop = false
  for (let page = 1; page <= maxPages && !stop; page++) {
    const html = await fetchText(`${BASE}/tournaments${page > 1 ? `?page=${page}` : ''}`, { maxAgeHours: 6 })
    const { tournaments } = parseListing(html)
    if (!tournaments.length) break
    let freshOnPage = 0
    const pageStartEvents = events.length, pageStartEntries = entries.length
    for (const t of tournaments) {
      if (since && t.date < since) { stop = true; continue }
      const id = eventIdFromUrl(t.url)
      if (knownEventIds.has(id) && !refresh) continue
      freshOnPage++
      try {
        const ev = await fetchText(t.url, { maxAgeHours: 24 * 14 })
        const parsed = parseEventPage(ev)
        const tier = classifyTier(t.name, t.siteTier, opts.tierRules)
        const event: MetaEvent = {
          id, source: SOURCE, name: t.name, date: t.date, tier, format: 'constructed',
          players: t.players ?? parsed.players, country: t.country, region: t.region, url: t.url,
          fullStandings: !!t.players && parsed.rows.length >= t.players, fetchedAt: now,
        }
        events.push(event)
        log(`  ${t.date} ${tier.padEnd(8)} ${t.name} — ${parsed.rows.length} decks${t.players ? ` / ${t.players} players` : ''}`)
        for (const r of parsed.rows) {
          try {
            const deckHtml = await fetchText(r.deckUrl, { maxAgeHours: Infinity })
            const deck = parseDeckPage(deckHtml, r.deckName)
            if (!deck) { errors.push(`no deck data: ${r.deckUrl}`); continue }
            entries.push({
              id: `${id}#${r.placement}-${slug(r.player)}`, eventId: id, player: r.player, placement: r.placement,
              deck, deckUrl: r.deckUrl, sourceLabel: [r.elements.map((e) => e[0].toUpperCase() + e.slice(1)).join('/'), r.avatar].filter(Boolean).join(' '),
            })
          } catch (e) { errors.push(`${r.deckUrl}: ${(e as Error).message}`) }
        }
      } catch (e) { errors.push(`${t.url}: ${(e as Error).message}`) }
    }
    opts.onPage?.({ events: events.slice(pageStartEvents), entries: entries.slice(pageStartEntries) })
    // incremental: a full page of events we already hold means everything older is held too
    if (!refresh && freshOnPage === 0 && knownEventIds.size) stop = true
  }
  return { events, entries, errors }
}
