// Fixes from reviewing the games played against the computer, 20–29 Nov 2026 (the match archive).
//  1. A Pathfinder with no void or rubble next to it spent its avatar's turn on "Tap → if able, play the
//     topmost site adjacent", which then did nothing: an ability whose only effect is tapping its source
//     is not a move.
//  2. When the Peaks Fell ("choose any number of allied sites") rolled snow from every site, over the
//     computer's own Frost Mage: the picks that help on their own are now also offered together.
//  3. With no minion on the board, the chase/flee terms counted a distance of 99, so losing the last
//     minion cost ~120 HP while the foe was at death's door (and for an Interrogator), and the computer
//     took a hit to its own death's door rather than block with its last unit.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, summonCard, castMagic, waiveThreshold } from './helpers'
import { expandActions, avatarOf, siteAt, GRID_W, GRID_H, type GameState, type PlayerId } from '../src'
import { explainEval } from '../src/bot/eval'
import { DEFAULT_WEIGHTS } from '../src/bot/eval.weights'
import '../src/cards/scripts/index'

const blazes = (g: GameState) => expandActions(g, 0).filter((e) => e.action.t === 'activate' && (e.action as any).ability === 'blaze')

describe('the computer does not spend a turn on an ability that only taps', () => {
  function pathfinder(): GameState {
    const g = newGame(); keepBoth(g)
    const av = avatarOf(g, 0)
    av.name = 'Pathfinder'
    av.tapped = false
    return g
  }

  it('Pathfinder with no void or rubble beside it is not offered its site ability', () => {
    const g = pathfinder()
    for (let x = 0; x < GRID_W; x++) for (let y = 0; y < GRID_H; y++) if (!siteAt(g, x, y)) placeSite(g, 0, 'Rustic Village', x, y)
    expect(g.players[0].atlas.length).toBeGreaterThan(0)
    expect(blazes(g)).toHaveLength(0)
  })

  it('with a void beside it, it is', () => {
    const g = pathfinder()
    const av = avatarOf(g, 0)
    for (let x = 0; x < GRID_W; x++) for (let y = 0; y < GRID_H; y++) {
      if (x === av.x + 1 && y === av.y) continue // leave one void next to the avatar
      if (!siteAt(g, x, y)) placeSite(g, 0, 'Rustic Village', x, y)
    }
    expect(blazes(g)).toHaveLength(1)
  })
})

describe('"choose any number": the helpful picks are offered together', () => {
  it('When the Peaks Fell: snow from the sites that bury enemies, not from the one behind my own avatar', () => {
    const g = newGame(); keepBoth(g); waiveThreshold(g, 0)
    // my sites along my back row, the opponent's everywhere else
    for (let x = 0; x < GRID_W; x++) for (let y = 0; y < GRID_H; y++) if (!siteAt(g, x, y)) placeSite(g, y === 0 ? 0 : 1, 'Rustic Village', x, y)
    for (const s of Object.values(g.sites)) s.controller = s.y === 0 ? 0 : 1
    const me = avatarOf(g, 0)
    me.x = 3; me.y = 0 // my avatar stands in front of my site at (3,0): snow from there would bury it
    summonCard(g, 1, 'Escyllion Cyclops', 0, 1)
    summonCard(g, 1, 'Escyllion Cyclops', 1, 2)
    castMagic(g, 0, 'When the Peaks Fell')
    const p: any = g.prompts[0]
    expect(p?.kind).toBe('chooseTargets')
    const at = (x: number) => siteAt(g, x, 0)!.id
    const picks = expandActions(g, 0).map((e) => (e.action as any).choice as string[])
    // "all of them" was the only pick with both enemy-burying sites, and it buried my avatar too
    expect(picks.some((c) => Array.isArray(c) && c.length === GRID_W)).toBe(true)
    const together = picks.find((c) => Array.isArray(c) && c.includes(at(0)) && c.includes(at(1)) && !c.includes(at(3)))
    expect(together, 'the two enemy-burying sites, offered together without the one behind my avatar').toBeDefined()
  })
})

describe('no minion on the board is a bounded distance', () => {
  function emptyBoards(foeAtDeathsDoor: boolean): GameState {
    const g = newGame(); keepBoth(g)
    for (const u of Object.values(g.units)) if (!u.isAvatar) delete g.units[u.id]
    const foe = avatarOf(g, 1 as PlayerId)
    if (foeAtDeathsDoor) { foe.life = 0; foe.deathsDoor = true }
    return g
  }

  it("chasing a death's-door foe with no minion counts one step past the far corner", () => {
    const g = emptyBoards(true)
    const t = explainEval(g, 0).terms
    expect(t.chaseDeathsDoor).toBe(-DEFAULT_WEIGHTS.chaseDeathsDoor * DEFAULT_WEIGHTS.noUnitDistance)
    expect(DEFAULT_WEIGHTS.noUnitDistance).toBeLessThan(GRID_W + GRID_H)
  })

  it('so the last minion is worth its place, not ~120 HP', () => {
    const g = emptyBoards(true)
    const none = explainEval(g, 0).terms.chaseDeathsDoor
    const me = avatarOf(g, 0)
    summonCard(g, 0, 'Escyllion Cyclops', me.x, me.y)
    const one = explainEval(g, 0).terms.chaseDeathsDoor
    expect(one - none).toBeLessThanOrEqual(DEFAULT_WEIGHTS.chaseDeathsDoor * DEFAULT_WEIGHTS.noUnitDistance)
    expect(one - none).toBeGreaterThan(0) // still better to have a unit closing in
  })
})
