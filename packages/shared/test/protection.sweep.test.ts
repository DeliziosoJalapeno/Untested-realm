// Protected from X (codex): X can't damage, destroy, banish, modify, move or impede the unit, change a
// Protected Avatar's life, or affect its healing. Cards that change a unit DIRECTLY (not through the effect
// API) now check it too. Humming Hummocks = Protected from all but units; Key to the City = from sites.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, giveArtifact, placeSite, fillSites, castMagic, waiveThreshold } from './helpers'
import { avatarOf, type GameState, type UnitState } from '../src'
import { makeCtx } from '../src/engine/effects'
import { getScript } from '../src/cards/scripts/registry'
import '../src/cards/scripts/index'

function board() { const g = newGame() as GameState; keepBoth(g); fillSites(g, 0); waiveThreshold(g, 0); return g }
/** Humming Hummocks' shield around (x,y) for `player`'s allies */
function hummocks(g: GameState, player: 0 | 1, x: number, y: number) {
  for (const s of Object.values(g.sites)) if (s.x === x && s.y === y) delete g.sites[s.id]
  const hum = placeSite(g, player, 'Humming Hummocks', x, y)
  g.flow = { ...(g.flow ?? {}), protectedFromNonUnits: [{ siteId: hum.id, player, turn: g.turn }] }
}
const old = (u: UnitState) => { u.enteredTurn = -1; return u }

describe('Magic sweeps skip a unit Protected from Magic', () => {
  it('Blasphemy does not tap a Hummocks-protected minion', () => {
    const g = board()
    hummocks(g, 1, 2, 2)
    const safe = old(summonCard(g, 1, 'Stygian Archers', 2, 2))
    const hit = old(summonCard(g, 1, 'Stygian Archers', 0, 0))
    castMagic(g, 0, 'Blasphemy')
    expect(safe.tapped).toBe(false)
    expect(hit.tapped).toBe(true)
  })

  it('Lifewish does not heal a Protected Avatar', () => {
    const g = board()
    const av = avatarOf(g, 1); av.life = 5
    hummocks(g, 1, av.x, av.y)
    castMagic(g, 0, 'Lifewish')
    expect(av.life).toBe(5)
  })

  it('Twist of Fate leaves a Protected Avatar its own life', () => {
    const g = board()
    const me = avatarOf(g, 0), them = avatarOf(g, 1)
    me.life = 5; them.life = 15
    hummocks(g, 1, them.x, them.y)
    castMagic(g, 0, 'Twist of Fate', { targets: [] })
    expect(them.life).toBe(15)
    expect(me.life).toBe(15)
  })

  it('Cave-In leaves a Protected minion on the surface', () => {
    const g = board()
    hummocks(g, 1, 2, 2)
    const safe = old(summonCard(g, 1, 'Stygian Archers', 2, 2))
    const site = Object.values(g.sites).find((s) => s.x === 2 && s.y === 2)!
    const av = avatarOf(g, 0); av.x = 2; av.y = 1
    castMagic(g, 0, 'Cave-In', { targets: [site.id] })
    expect(safe.region).toBe('surface')
  })
})

describe('site effects skip a unit Protected from sites', () => {
  it('Mudslide does not slide a Key to the City bearer', () => {
    const g = board()
    const mud = placeSite(g, 1, 'Mudslide', 2, 0)
    const keyed = old(summonCard(g, 0, 'Stygian Archers', 2, 2)); giveArtifact(g, keyed, 'Key to the City')
    const plain = old(summonCard(g, 0, 'Stygian Archers', 2, 3))
    getScript('Mudslide')!.conts!.slide(makeCtx(g, mud.id, 1, []), {}, 'right')
    expect(keyed.x).toBe(2)
    expect(plain.x).toBe(3)
  })

  it('Deep Snow does not tap a Key to the City bearer', () => {
    const g = board()
    const snow = placeSite(g, 1, 'Deep Snow', 2, 1)
    const keyed = old(summonCard(g, 0, 'Stygian Archers', 2, 2)); giveArtifact(g, keyed, 'Key to the City')
    const plain = old(summonCard(g, 0, 'Stygian Archers', 2, 2))
    const target = Object.values(g.sites).find((s) => s.x === 2 && s.y === 2)!
    getScript('Deep Snow')!.conts!.snow(makeCtx(g, snow.id, 1, []), {}, [target.id])
    expect(keyed.tapped).toBe(false)
    expect(plain.tapped).toBe(true)
  })
})

describe('artifact effects skip a unit Protected from artifacts', () => {
  it('Chains of Prometheus does nothing when the strongest minion is protected', () => {
    const g = board()
    hummocks(g, 0, 2, 2)
    const big = old(summonCard(g, 0, 'Stygian Archers', 2, 2))
    const small = old(summonCard(g, 0, 'Bone Jumble', 0, 0))
    const chains = { id: 'achains', cardId: 'cchains', name: 'Chains of Prometheus', conjuredBy: 1, x: 4, y: 3, region: 'surface', carriedBy: null, tapped: false } as any
    g.artifacts[chains.id] = chains
    getScript('Chains of Prometheus')!.onCardDrawn!(makeCtx(g, chains.id, 1, []), 0, 'spellbook')
    expect(big.tapped).toBe(false)
    expect(small.tapped).toBe(false)
  })
})
