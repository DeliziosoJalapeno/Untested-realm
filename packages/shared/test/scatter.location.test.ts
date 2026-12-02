// Scatter pushes everything at ONE location — a location is a square AND a region (codex) — and that region
// is the caster's: a surface caster scatters the site's surface, leaving what is burrowed beneath it; a
// caster below ground scatters the subsurface, leaving the surface (and its auras) alone.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite, castMagic, waiveThreshold } from './helpers'
import { aura2x2Squares } from '../src'

function setup(casterRegion: 'surface' | 'underground') {
  const g: any = newGame(); keepBoth(g); waiveThreshold(g, 0)
  placeSite(g, 0, 'Active Volcano', 0, 3)
  const av = g.units[g.players[0].avatarUnitId]; av.x = 0; av.y = 3; av.region = casterRegion // out of the way
  placeSite(g, 0, 'Active Volcano', 2, 1) // the target
  placeSite(g, 0, 'Active Volcano', 2, 0) // somewhere to push to
  const top = summonCard(g, 1, 'Stygian Archers', 2, 1); top.enteredTurn = 0
  const below = summonCard(g, 1, 'Bone Jumble', 2, 1); below.enteredTurn = 0; below.region = 'underground'
  g.cards['cra1'] = { id: 'cra1', name: 'Acid Rain', owner: 0 }
  g.auras['ra1'] = { id: 'ra1', cardId: 'cra1', name: 'Acid Rain', controller: 0, squares: aura2x2Squares({ x: 2, y: 1 }, false), anchor: { x: 2, y: 1 } }
  castMagic(g, 0, 'Scatter', { targets: [`sq:2,1,${casterRegion}`] }) // a target shares the caster's region
  return { g, top, below }
}

describe("Scatter pushes the target location in the caster's region", () => {
  it('a caster on the surface: the surface unit and the aura, not the unit beneath', () => {
    const { g, top, below } = setup('surface')
    const p = g.prompts[0]
    expect(p?.kind).toBe('chooseTargets')
    expect([...p.data.candidates].sort()).toEqual([top.id, 'ra1'].sort())
    expect(p.data.candidates).not.toContain(below.id)
  })

  it('a caster underground: only the unit beneath (alone → straight to where it goes)', () => {
    const { g, below } = setup('underground')
    const p = g.prompts[0]
    expect(p?.kind).toBe('chooseSquare')
    expect(p?.title).toBe('Scatter: where is Bone Jumble pushed?')
    expect(p?.data?.squares?.length).toBeGreaterThan(0)
    expect(below.region).toBe('underground')
  })
})
