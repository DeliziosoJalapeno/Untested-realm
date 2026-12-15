// Codex, Protected from X: "X cannot target, damage, destroy, banish, modify, move, or impede the movement or
// attacks of the Protected unit. X cannot cause a Protected Avatar to lose or gain life, and cannot affect the
// healing that a Protected unit receives." The effect API now holds protection for heal / gainLife / loseLife,
// and a unit Protected from sites (Key to the City) isn't stopped from attacking by a site (Dome of Osiros).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, giveArtifact, placeSite, fillSites, act, settlePrompts } from './helpers'
import { type GameState } from '../src'
import { makeCtx } from '../src/engine/effects'
import '../src/cards/scripts/index'

function board() { const g = newGame() as GameState; keepBoth(g); return g }
const avatarOf = (g: GameState, p: 0 | 1) => g.units[g.players[p].avatarUnitId]
const lifeOf = (g: GameState, p: 0 | 1) => avatarOf(g, p).life ?? 0

describe('Protected from X: life and healing', () => {
  it('a site cannot make an Avatar Protected from sites lose or gain life', () => {
    const g = board()
    const av = avatarOf(g, 0)
    giveArtifact(g, av, 'Key to the City')
    const site = placeSite(g, 1, 'Cursed Land', av.x, av.y === 0 ? 1 : av.y - 1)
    const life = lifeOf(g, 0)
    makeCtx(g, site.id, 1, []).loseLife(0, 2)
    expect(lifeOf(g, 0)).toBe(life)
    makeCtx(g, site.id, 1, []).gainLife(0, 2)
    expect(lifeOf(g, 0)).toBe(life)
  })

  it('without protection the same site changes life', () => {
    const g = board()
    const av = avatarOf(g, 0)
    const site = placeSite(g, 1, 'Cursed Land', av.x, av.y === 0 ? 1 : av.y - 1)
    const life = lifeOf(g, 0)
    makeCtx(g, site.id, 1, []).loseLife(0, 2)
    expect(lifeOf(g, 0)).toBe(life - 2)
  })

  it('Humming Hummocks: a Magic cannot make a nearby allied Avatar lose life', () => {
    const g = board()
    const av = avatarOf(g, 0)
    const hum = placeSite(g, 0, 'Humming Hummocks', av.x, av.y)
    g.flow = { ...(g.flow ?? {}), protectedFromNonUnits: [{ siteId: hum.id, player: 0, turn: g.turn }] }
    const life = lifeOf(g, 0)
    const foe = avatarOf(g, 1)
    makeCtx(g, foe.id, 1, [], undefined, undefined, { kind: 'magic', name: 'Test Curse' } as any).loseLife(0, 3)
    expect(lifeOf(g, 0)).toBe(life)
  })

  it('a site cannot heal a unit Protected from sites', () => {
    const g = board()
    const u = summonCard(g, 0, 'Stygian Archers', 2, 2); u.damage = 2
    giveArtifact(g, u, 'Key to the City')
    const site = placeSite(g, 0, 'Rustic Village', 2, 2)
    makeCtx(g, site.id, 0, []).heal(u.id, 2)
    expect(u.damage).toBe(2)
    makeCtx(g, u.id, 0, []).heal(u.id, 2) // a unit source still can
    expect(u.damage).toBe(0)
  })
})

describe('Protected from sites: attacks are not impeded by a site', () => {
  it('a Key to the City bearer attacks a minion on Dome of Osiros; others cannot', () => {
    const g = board(); fillSites(g, 1)
    for (const s of Object.values(g.sites)) if (s.x === 2 && s.y === 2) delete g.sites[s.id]
    placeSite(g, 1, 'Dome of Osiros', 2, 2)
    const foe = summonCard(g, 1, 'Bone Jumble', 2, 2); foe.enteredTurn = -1
    const plain = summonCard(g, 0, 'Bone Jumble', 2, 2); plain.enteredTurn = -1
    // an attack the location forbids is refused (the action just moves nowhere): the foe is untouched
    act(g, 0, { t: 'moveAttack', unitId: plain.id, path: [], attack: { unit: foe.id } } as any); settlePrompts(g)
    expect(g.units[foe.id]).toBeDefined()
    const keyed = summonCard(g, 0, 'Stygian Archers', 2, 2); keyed.enteredTurn = -1
    giveArtifact(g, keyed, 'Key to the City')
    act(g, 0, { t: 'moveAttack', unitId: keyed.id, path: [], attack: { unit: foe.id } } as any); settlePrompts(g)
    expect(g.units[foe.id]).toBeUndefined()
  })
})
