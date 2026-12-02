// "Gargantula is not able to target animated Auras." An Enchantress-animated aura IS a minion, but
// its body is the aura's AREA (a 2x2 block, or the two squares a wall borders). A here/adjacent/nearby
// unit bound was measured to the target's ANCHOR square only, so a multi-square minion adjacent to
// Gargantula by a non-anchor part was neither offered nor accepted. Now:
//   · the bound reaches any square the target occupies (every adjacent/nearby unit spec benefits);
//   · the drag lands the body in a legal placement covering Gargantula's square (controller picks);
//   · the cocoon is cut free by a unit at ANY of the body's locations.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, fillSites, waiveThreshold, act, answer } from './helpers'
import { avatarOf, getScript, legalTargetsFor, occupies, type GameState } from '../src'
import { grantedAbilities } from '../src/engine/statics'
import '../src/cards/scripts/index'

function board(): GameState {
  const g = newGame(); keepBoth(g); fillSites(g); waiveThreshold(g, 0)
  return g
}

/** an enemy aura animated into a minion whose body is the aura's area */
function animatedAura(g: any, squares: { x: number; y: number }[], body: Record<string, unknown>, edge?: unknown): string {
  const cardId = `caura${g.nextId++}`
  g.cards[cardId] = { id: cardId, name: 'Crusade', owner: 1 }
  const auraId = `raura${g.nextId++}`
  g.auras[auraId] = { id: auraId, cardId, name: 'Crusade', controller: 1, squares, enteredTurn: 0, ...(edge ? { edge } : {}) }
  const unitId = `uaura${g.nextId++}`
  g.units[unitId] = {
    id: unitId, cardId, name: 'Crusade', owner: 1, controller: 1, isAvatar: false,
    region: 'surface', tapped: false, damage: 0, enteredTurn: 0,
    modifiers: [], carrying: [], carryingUnits: [], usedThisTurn: {}, counters: { animatedAura: auraId }, ...body,
  }
  return unitId
}

function castGargantula(g: GameState, at: { x: number; y: number }, targets: string[]): void {
  const cardId = `ctest${g.nextId++}`
  g.cards[cardId] = { id: cardId, name: 'Gargantula', owner: 0 } as any
  g.players[0].hand.push(cardId); g.players[0].mana = 20
  act(g, 0, { t: 'castSpell', cardId, casterId: avatarOf(g, 0).id, at, targets })
}

function offered(g: GameState, at: { x: number; y: number }): string[] {
  const script = getScript('Gargantula')!
  const caster = { ...avatarOf(g, 0), x: at.x, y: at.y }
  return legalTargetsFor(g, { script, specs: script.genesisTargets!, caster, player: 0, magic: false, source: 'Gargantula' } as any, [])
    .map((r) => ('unit' in r ? r.unit : ''))
}

const gargantula = (g: GameState) => Object.values(g.units).find((u) => u.name === 'Gargantula')!

describe('Gargantula vs animated auras', () => {
  it('drags and cocoons a 1x1 animated aura', () => {
    const g = board()
    const aura = animatedAura(g, [{ x: 2, y: 2 }], { x: 2, y: 2 })
    expect(offered(g, { x: 2, y: 1 })).toContain(aura)
    castGargantula(g, { x: 2, y: 1 }, [aura])
    expect(occupies(g.units[aura], 2, 1)).toBe(true)
    expect(g.units[aura].disabled).toBe(true)
  })

  it('a 2x2 animated aura adjacent only by a NON-anchor part is offered, dragged over her square, and cocooned', () => {
    const g = board()
    // block (2,2)-(3,3), anchored at (2,2); Gargantula at (4,2) touches only its (3,2) part
    const aura = animatedAura(g, [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }], { x: 2, y: 2, size: '2x2' })
    expect(offered(g, { x: 4, y: 2 }), 'offered as an adjacent minion').toContain(aura)
    castGargantula(g, { x: 4, y: 2 }, [aura])
    // several placements cover (4,2) on a 5-wide board → the controller picks one
    expect(g.prompts[0]?.kind).toBe('teleportPlace')
    const places = g.prompts[0].data.placements as { squares: { x: number; y: number }[] }[]
    expect(places.length).toBeGreaterThan(1)
    expect(places.every((p) => p.squares.some((s) => s.x === 4 && s.y === 2)), 'every placement covers her square').toBe(true)
    answer(g, 1)
    const prey = g.units[aura]
    expect(occupies(prey, 4, 2, 'surface'), 'dragged onto her square').toBe(true)
    expect(prey.disabled, 'wrapped in silk').toBe(true)
    expect(prey.counters?.cocooned).toBe(1)
    // Gargantula shares a location with the cocoon (not its anchor) → she can cut it free
    const free = grantedAbilities(g, gargantula(g)).find((a) => a.key === `cocoon:free:${aura}`)
    expect(free, 'a unit at any of its locations may cut it free').toBeTruthy()
  })

  it('a wall (edge) animated aura adjacent only by its second square is offered and cocooned', () => {
    const g = board()
    // wall bordering (1,1)|(1,2): body anchored at (1,1) with an extra part at (1,2); Gargantula at (0,2)
    const aura = animatedAura(g, [{ x: 1, y: 1 }], { x: 1, y: 1, extraSquares: [{ x: 1, y: 2, region: 'surface' }] }, { a: { x: 1, y: 1 }, b: { x: 1, y: 2 } })
    expect(offered(g, { x: 0, y: 2 })).toContain(aura)
    castGargantula(g, { x: 0, y: 2 }, [aura])
    if (g.prompts[0]?.kind === 'teleportPlace') answer(g, 0)
    const prey = g.units[aura]
    expect(occupies(prey, 0, 2, 'surface'), 'dragged onto her square').toBe(true)
    expect(prey.disabled).toBe(true)
  })

  it('a multi-square minion already covering her square is cocooned where it stands', () => {
    const g = board()
    const aura = animatedAura(g, [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }], { x: 2, y: 2, size: '2x2' })
    castGargantula(g, { x: 3, y: 3 }, [aura])
    expect(g.prompts.length, 'no placement prompt').toBe(0)
    expect(g.units[aura].x).toBe(2)
    expect(g.units[aura].y).toBe(2)
    expect(g.units[aura].disabled).toBe(true)
  })
})
