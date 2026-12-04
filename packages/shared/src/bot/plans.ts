// Deck game plans: how a particular kind of deck wants to be piloted, taken from games a strong player
// won with it. The bot recognises a plan by the deck's contents (the game doesn't keep deck names), so
// a player's own variants of the deck get the plan too. A plan steers the openings the search is weakest
// at — which cards to mulligan, which site goes where — and adds one eval term for the shape of the board.
import type { GameState, PlayerId } from '../engine/types'
import { getCard } from '../cards/db'
import { GRID_H } from '../engine/grid'

export interface DeckPlan {
  name: string
  /** does `me`'s deck follow this plan? (looks only at `me`'s own cards — fair) */
  matches: (state: GameState, me: PlayerId) => boolean
  /** opening-hand worth of a card (higher keeps); cards at `mulliganKeep` or above are never sent back */
  mulliganScore: (name: string, handNames: string[]) => number
  mulliganKeep: number
  /** sites for the forced first site under the Avatar, best first; the anchor never goes there */
  firstSites: string[]
  /** the site that goes directly in front of the Avatar as early as possible */
  anchor: string
  /** sites that make the wall on the front row's middle three squares */
  wall: string[]
}

const owns = (state: GameState, me: PlayerId, name: string): boolean => {
  for (const id in state.cards) { const c = state.cards[id]; if (c.owner === me && c.name === name) return true }
  return false
}

// ── Air wall Interrogator ("Aerator") ──
// From the user's four wins with Aerator against the Thinking bot (Dec 2026):
//  · mulligan three every game: keep Perilous Bridge, the cheap Airborne/Stealth units and one utility
//    site; send back late or situational cards (Hounds, Torshammar Trinket, Blightstone, Chaos Twister,
//    Lightning Bolt) and the third site
//  · first site under the Avatar is a utility site (Open Mausoleum, Updraft Ridge, Gothic Tower, Darkest
//    Dungeon); the second is Perilous Bridge directly in front of the Avatar, every game
//  · then Bottomless Pit / The Void / Open Mausoleum / Wuthering Heights on the rest of the front row
//    (b2, d2), towers and peaks behind on the back row; the Avatar stays home
const AIR_WALL_CORE = new Set([
  'Gossamer Ghost', 'Phase Assassin', 'Sissi Marksmen', 'Gibbous Nightgaunts', 'Highland Falconer',
  'Vampire Bats', 'Palliburrie Bats', 'Screamer', 'Witherwing Hero',
])
const AIR_WALL_PITCH = new Set([
  'Blightstone', 'Chaos Twister', 'Torshammar Trinket', 'Hounds of Ondaros', 'Lightning Bolt', 'Cloud Spirit',
  'Thundering Giant', 'Grandmaster Wizard', 'Rolling Boulder', 'Sphere of Animosity', 'The Black Plague',
])
const AIR_WALL_UTILITY = ['Open Mausoleum', 'Updraft Ridge', 'Gothic Tower', 'Darkest Dungeon', 'Dark Tower']

export const AIR_WALL_INTERROGATOR: DeckPlan = {
  name: 'Air wall Interrogator',
  matches: (state, me) => {
    const av = state.units[state.players[me].avatarUnitId]
    return av?.name === 'Interrogator' && owns(state, me, 'Perilous Bridge') && (owns(state, me, 'Bottomless Pit') || owns(state, me, 'The Void'))
  },
  mulliganScore: (name, hand) => {
    if (name === 'Perilous Bridge') return 10
    if (AIR_WALL_CORE.has(name)) return 9
    if (AIR_WALL_PITCH.has(name)) return 1
    const def = getCard(name)
    if (def.type === 'Site') {
      const i = AIR_WALL_UTILITY.indexOf(name)
      if (i < 0) return name === 'Lone Tower' || name === 'Bottomless Pit' ? 4 : 2
      // the best utility site in hand is the first site; a second one is only fair
      const better = hand.some((h) => { const j = AIR_WALL_UTILITY.indexOf(h); return j >= 0 && j < i })
      return better ? 5 : 8
    }
    return (def.cost ?? 0) >= 5 ? 2 : 6
  },
  mulliganKeep: 9,
  firstSites: AIR_WALL_UTILITY,
  anchor: 'Perilous Bridge',
  wall: ['Perilous Bridge', 'Bottomless Pit', 'The Void', 'Open Mausoleum', 'Wuthering Heights'],
}

export const DECK_PLANS: DeckPlan[] = [AIR_WALL_INTERROGATOR]

/** the plan `me`'s deck follows, or null */
export function deckPlanFor(state: GameState, me: PlayerId): DeckPlan | null {
  for (const p of DECK_PLANS) if (p.matches(state, me)) return p
  return null
}

/** the plan's mulligan: the (up to three) lowest-scoring cards below the keep line */
export function planMulligan(plan: DeckPlan, state: GameState, me: PlayerId): string[] {
  const hand = state.players[me].hand
  const names = hand.map((id) => state.cards[id].name)
  return hand
    .map((id) => ({ id, s: plan.mulliganScore(state.cards[id].name, names) }))
    .filter((c) => c.s < plan.mulliganKeep)
    .sort((a, b) => a.s - b.s)
    .slice(0, 3)
    .map((c) => c.id)
}

/** the plan's pick for the forced first site among `ids`: a utility site, never the anchor or a wall site */
export function planFirstSite(plan: DeckPlan, state: GameState, ids: string[]): string | null {
  for (const n of plan.firstSites) { const id = ids.find((i) => state.cards[i].name === n); if (id) return id }
  return ids.find((i) => state.cards[i].name !== plan.anchor && !plan.wall.includes(state.cards[i].name)) ?? null
}

/** how well `me`'s sites follow the plan's wall: the anchor directly in front of the Avatar counts most,
 *  each other wall site on the front row's middle three squares counts one */
export function planWallScore(plan: DeckPlan, state: GameState, me: PlayerId): number {
  const av = state.units[state.players[me].avatarUnitId]
  const frontY = me === 0 ? 1 : GRID_H - 2
  let v = 0
  for (const s of Object.values(state.sites)) {
    if (s.controller !== me || s.isRubble || s.y !== frontY) continue
    if (s.name === plan.anchor && av && s.x === av.x) v += 2
    else if (plan.wall.includes(s.name) && s.x >= 1 && s.x <= 3) v += 1
  }
  return v
}
