// The Imposter's mask, for the computer players. "(3) → Banish an Avatar from your collection to mask
// yourself. Gain their abilities until damaged or until you put on a new mask." What a mask is worth depends
// on the board: Sorcerer's and Witch's taps pay once the avatar has stopped playing sites, Interrogator pays
// with allies that can reach the enemy avatar, Ironclad when the Imposter is under threat, Archimago,
// Deathspeaker and Flamecaller only with the right cards in the cemetery. Both computers use this: the search
// bot scores the mask it wears (eval.ts) and the Fast bot decides when to put one on and which.
import type { GameState, PlayerId } from '../engine/types'
import { getCard } from '../cards/db'
import { avatarOf } from '../engine/grid'
import { collectionNames, collectionBanned } from '../engine/statics'

/** the mask this player's Imposter wears now, if any */
export const imposterMaskOf = (state: GameState, me: PlayerId): string | undefined => state.flow?.imposterMask?.[me]

const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

/** What wearing `name` is worth to `me` on this board, in evaluation points (a site is worth 30, a
 *  3-cost aura about 12). 0 for a mask that would do nothing here. */
export function maskWorth(state: GameState, me: PlayerId, name: string): number {
  const av = avatarOf(state, me)
  if (!av) return 0
  const p = state.players[me]
  const mySites = Object.values(state.sites).filter((s) => s.controller === me && !s.isRubble)
  // once the avatar stops playing sites, its tap is free for the mask's tap ability
  const tapFree = mySites.length >= 5 ? 1 : mySites.length === 4 ? 0.5 : 0.15
  const allies = Object.values(state.units).filter((u) => u.controller === me && !u.isAvatar && !u.carriedBy)
  const foes = Object.values(state.units).filter((u) => u.controller !== me && !u.isAvatar && !u.carriedBy)
  const dead = p.cemetery.map((id) => state.cards[id]?.name).filter(Boolean).map((n) => getCard(n))
  switch (name) {
    case 'Sorcerer': return 16 * tapFree // Tap → draw a spell
    case 'Witch': return 14 * tapFree // Tap → curse: 2 life, or -3 power, or their spells cost more
    case 'Interrogator': return Math.min(16, 4 * allies.length) // an ally striking their avatar draws a spell or costs them 3 life
    case 'Ironclad': { // takes 2 less damage
      const threats = foes.filter((u) => cheb(u, av) <= 2).length
      return Math.min(16, 3 + 3 * threats + ((av.life ?? 20) <= 8 ? 6 : 0))
    }
    case 'Avatar of Earth': { // +1 power for each nearby earth site
      const near = mySites.filter((s) => cheb(s, av) <= 1 && (getCard(s.name).elements ?? []).some((e) => /earth/i.test(e))).length
      return Math.min(12, 3 * near)
    }
    case 'Archimago': { // banish three magics from the cemetery → cast a copy of one
      const magics = dead.filter((c) => c.type === 'Magic').length
      return magics >= 3 ? 12 : 0
    }
    case 'Deathspeaker': // cast a copy of a dead minion each turn
      return Math.min(12, 3 * dead.filter((c) => c.type === 'Minion').length)
    case 'Flamecaller': { // tap, banish dead fire minions → a projectile for the sum of their fire threshold
      const fire = dead.filter((c) => c.type === 'Minion').reduce((n, c) => n + (c.thresholds?.fire ?? 0), 0)
      return fire >= 2 ? Math.min(12, 3 * fire) * Math.max(tapFree, 0.5) : 0
    }
    case 'Enchantress': { // animate an aura whenever you cast a spell
      const auras = p.hand.map((id) => getCard(state.cards[id].name)).filter((c) => c.type === 'Aura').length
      return Math.min(9, 3 * auras)
    }
    case 'Avatar of Air': { // fly a unit atop an Air site to a nearby site
      const ground = mySites.find((s) => s.x === av.x && s.y === av.y)
      return ground && (getCard(ground.name).elements ?? []).some((e) => /air/i.test(e)) && allies.length ? 4 : 1
    }
    case 'Pathfinder': return 1
    default: return 4
  }
}

/** The avatars this player could mask as now (in the collection, not banned), the best first. */
export function maskChoices(state: GameState, me: PlayerId): { name: string; worth: number }[] {
  return collectionNames(state, me)
    .filter((n) => n !== 'Imposter' && getCard(n).type === 'Avatar' && !collectionBanned(state, me, n))
    .map((name) => ({ name, worth: maskWorth(state, me, name) }))
    .sort((a, b) => b.worth - a.worth)
}
