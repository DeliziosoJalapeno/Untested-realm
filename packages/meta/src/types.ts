// The normalized data model every source adapter writes into and every analysis reads from.
// Sources disagree on what they publish (a top-8 list, full standings, round-by-round pairings, a single
// decklist, an article), so every field past the essentials is optional and the analysis only uses a
// signal where the data behind it exists.

import type { DeckList } from '../../shared/src/engine/decks'
export type { DeckList }

/** How much an event says about the field a Pro Tour will see. Ordered strongest → weakest. */
export type EventTier = 'premier' | 'regional' | 'local' | 'online' | 'social' | 'testing'

export const TIERS: readonly EventTier[] = ['premier', 'regional', 'local', 'online', 'social', 'testing']

export interface MetaEvent {
  /** stable id: `<source>:<source's own id>` */
  id: string
  source: string
  name: string
  /** ISO date (YYYY-MM-DD) the event was played */
  date: string
  tier: EventTier
  format: 'constructed' | 'sealed' | 'draft' | 'other'
  /** players who entered, when the source says (sorcerycard.io and the official system do) */
  players?: number
  country?: string
  region?: string
  url?: string
  /** true when every entrant's result is known (full standings), false for top-cut-only lists. Decides
   *  whether presence in the data can be read as presence in the field. */
  fullStandings?: boolean
  /** ISO timestamp of the last time a source wrote this event */
  fetchedAt?: string
}

export interface MatchRecord { wins: number; losses: number; draws: number }

export interface MetaEntry {
  /** stable id: `<eventId>#<player key>` */
  id: string
  eventId: string
  player: string
  /** 1 = winner. Unknown for decklist-only entries. */
  placement?: number
  record?: MatchRecord
  deck: DeckList
  deckUrl?: string
  /** archetype the SOURCE labelled it with (kept for comparison; our own classifier decides) */
  sourceLabel?: string
  /** a manual override: forces this entry into a named archetype */
  archetypeOverride?: string
}

export type MatchResult = 'A' | 'B' | 'draw'

export interface MetaMatch {
  id: string
  eventId: string
  round?: number
  /** entry ids, so each side's deck (and so archetype) is known */
  a: string
  b: string
  result: MatchResult
  /** 'sim' for engine self-play, 'testing' for the team's own logged games, else the event's source */
  kind: 'tournament' | 'testing' | 'sim'
  games?: { a: number; b: number; draws?: number }
}

export interface ArticleMention { card?: string; avatar?: string; count: number }

export interface MetaArticle {
  id: string
  source: string
  url: string
  title: string
  author?: string
  date: string
  /** plain-text body (trimmed to a sane length) */
  text: string
  mentions: ArticleMention[]
  fetchedAt?: string
}

export interface MetaStore {
  version: 1
  events: Record<string, MetaEvent>
  entries: Record<string, MetaEntry>
  matches: Record<string, MetaMatch>
  articles: Record<string, MetaArticle>
  /** per-source bookkeeping (last sync, cursors) */
  sources: Record<string, { lastSync?: string; note?: string; [k: string]: unknown }>
}
