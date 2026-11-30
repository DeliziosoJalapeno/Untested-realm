// Fetch a decklist from a link: sorcerytcg.com (the official builder; public deck API), sorcerycard.io
// deck pages, or curiosa.io (being retired; served by the game server's importer, not repeated here).
import { extractSorceryDeckId, sorceryToDeck, type SorceryDeckRaw } from '../../../shared/src/cards/sorcerytcg'
import { fetchJson, fetchText } from '../util/http'
import { parseDeckPage } from './sorcerycard'
import type { DeckList } from '../types'

export async function fetchDeckLink(url: string): Promise<DeckList> {
  if (/sorcerycard\.io\/deck\//i.test(url)) {
    const deck = parseDeckPage(await fetchText(url, { maxAgeHours: Infinity }))
    if (!deck) throw new Error(`no deck data on ${url}`)
    return { ...deck, source: url }
  }
  const id = extractSorceryDeckId(url)
  if (id && !/curiosa\.io/i.test(url)) {
    const raw = await fetchJson<SorceryDeckRaw>(`https://api.sorcerytcg.com/api/decks/${id}`, { maxAgeHours: 24 })
    return { ...sorceryToDeck(raw), source: url }
  }
  throw new Error(`unsupported deck link (sorcerytcg.com and sorcerycard.io are supported): ${url}`)
}
