// Deck game plans: how a particular kind of deck wants to be piloted, taken from games a strong player
// won with it. The bot recognises a plan by the deck's contents (the game doesn't keep deck names), so
// a player's own variants of the deck get the plan too. A plan steers the openings the search is weakest
// at — which cards to mulligan, which site goes where — and adds one eval term for the shape of the board.
import type { GameState, PlayerId } from '../engine/types'
import type { EvalWeights } from './eval.weights'
import { getCard } from '../cards/db'
import { GRID_H } from '../engine/grid'
import { isBasicSite } from './human'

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
  /** the ways this deck can play a game, by name */
  styles: Record<string, PlanMatchup>
  /** the style to play against each opposing Avatar (public from the start); unlisted → `defaultStyle` */
  profiles: Record<string, string>
  defaultStyle: string
}

/** one way to play the deck (a matchup style) */
export interface PlanMatchup {
  name: string
  /** build the plan's wall (anchor in front, wall eval term) in this matchup? */
  wall: boolean
  /** this matchup's mulligan, replacing the plan's */
  mulliganScore?: (name: string, handNames: string[]) => number
  mulliganKeep?: number
  /** eval weights scaled in this matchup (multipliers) */
  weights?: Partial<Record<keyof EvalWeights, number>>
  /** fill the squares the foe Pathfinder could blaze into (its orthogonal void / rubble neighbours) */
  cutOffBlaze?: boolean
}

/** test harness only: play every plan deck in this style, whoever the opponent is (null → the profiles) */
let STYLE_OVERRIDE: string | null = null
export function setPlanStyleOverride(style: string | null): void { STYLE_OVERRIDE = style }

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

// Against Fire Pathfinder (the user's three games, Dec 2026, one won): charging minions (War Horse, Saracen
// Raiders, Redmane Hyena) hit sites for life faster than a wall goes up, and Saracen Raiders is cast onto
// your own sites, so no wall: sites to the side and behind, removal kept for the chargers, and Sissi /
// Phase Assassin at the Pathfinder, who walks into range. The user sent back the defensive sites, Whirling
// Blades (two times of three), Chaos Twister, Darkest Dungeon, and once Blink, Toolbox and Open Mausoleum;
// kept The Black Plague, Free City and Lightning Bolt. Sissi Marksmen is weak here (the user's read): the
// Pathfinder leaves its home row, so the shot across the edge rarely finds it, and Betrayal turns it on you.
// racing: damage to the foe Avatar counts 1.5×, a threat on it 2×, and building out of home toward the
// foe is no longer "premature"
const RACE_WEIGHTS: Partial<Record<keyof EvalWeights, number>> = { foeLifePressure: 1.5, foeAvatarThreatened: 2, homePremature: 0 }

const VS_PATHFINDER_PITCH: Record<string, number> = {
  'Whirling Blades': 1, 'Bottomless Pit': 1, "Old Mortimer's Den": 1, 'Wuthering Heights': 1,
  'Darkest Dungeon': 2, 'Chaos Twister': 2, 'Blink': 2, 'Toolbox': 2, 'Open Mausoleum': 2,
}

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
  styles: {
    // the wall (above): against decks that come at you on the ground — the user's Necromancer games
    wall: { name: 'wall', wall: true },
    // race: no wall, damage first, build wherever helps
    race: { name: 'race', wall: false, weights: RACE_WEIGHTS },
    // race and box in a Pathfinder. The user's read (Dec 2026): go full aggro and cut off their site
    // placements. A Pathfinder can only play sites by blazing into an orthogonally adjacent void or rubble,
    // so sites of mine on those squares stop its development.
    'race-cutoff': {
      name: 'race-cutoff', wall: false, weights: RACE_WEIGHTS, cutOffBlaze: true,
      mulliganScore: (name) => VS_PATHFINDER_PITCH[name] ?? 5, mulliganKeep: 3,
    },
  },
  // by opposing Avatar. Necromancer: the user's wins (and 9–1 for the bot against Fire Necromancer).
  // Pathfinder: the user's games and read. The rest are being worked out (see the matchup tests).
  profiles: { Necromancer: 'wall', Pathfinder: 'race-cutoff' },
  defaultStyle: 'wall',
}

export const DECK_PLANS: DeckPlan[] = [AIR_WALL_INTERROGATOR]

/** the plan `me`'s deck follows, or null */
export function deckPlanFor(state: GameState, me: PlayerId): DeckPlan | null {
  for (const p of DECK_PLANS) if (p.matches(state, me)) return p
  return null
}

/** the style `plan` plays in this game: its profile for the opposing Avatar, else its default */
export function planMatchup(plan: DeckPlan, state: GameState, me: PlayerId): PlanMatchup | null {
  if (STYLE_OVERRIDE && plan.styles[STYLE_OVERRIDE]) return plan.styles[STYLE_OVERRIDE]
  const foeAv = state.units[state.players[me === 0 ? 1 : 0].avatarUnitId]
  return plan.styles[(foeAv && plan.profiles[foeAv.name]) || plan.defaultStyle] ?? null
}

/** does the plan build its wall in this game? (not in a matchup that switches it off) */
export function planWallActive(plan: DeckPlan, state: GameState, me: PlayerId): boolean {
  return planMatchup(plan, state, me)?.wall ?? true
}

/** the plan's mulligan: the (up to three) lowest-scoring cards below the keep line */
export function planMulligan(plan: DeckPlan, state: GameState, me: PlayerId): string[] {
  const hand = state.players[me].hand
  const names = hand.map((id) => state.cards[id].name)
  const m = planMatchup(plan, state, me)
  const score = m?.mulliganScore ?? plan.mulliganScore
  const keep = m?.mulliganKeep ?? plan.mulliganKeep
  return hand
    .map((id) => ({ id, s: score(state.cards[id].name, names) }))
    .filter((c) => c.s < keep)
    .sort((a, b) => a.s - b.s)
    .slice(0, 3)
    .map((c) => c.id)
}

/** the plan's pick for the forced first site among `ids`: a plain site if there is one (the user's rule:
 *  basic sites go under the Avatar), else a utility site; never the anchor or a wall site */
export function planFirstSite(plan: DeckPlan, state: GameState, ids: string[]): string | null {
  const basic = ids.find((i) => isBasicSite(state.cards[i].name))
  if (basic) return basic
  for (const n of plan.firstSites) { const id = ids.find((i) => state.cards[i].name === n); if (id) return id }
  return ids.find((i) => state.cards[i].name !== plan.anchor && !plan.wall.includes(state.cards[i].name)) ?? null
}

/** how well `me`'s sites follow the plan's wall: the anchor directly in front of the Avatar counts most,
 *  each other wall site on the front row's middle three squares counts one */
export function planWallScore(plan: DeckPlan, state: GameState, me: PlayerId): number {
  if (!planWallActive(plan, state, me)) return 0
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
