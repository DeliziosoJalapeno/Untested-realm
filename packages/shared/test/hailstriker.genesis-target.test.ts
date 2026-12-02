// Hailstriker's Genesis targets a LOCATION ("Target an adjacent location"), not a unit. The client's Genesis
// picker used to send the clicked unit's id, which castSpell refuses ("Wrong target type."). These pin the
// engine side: the legal set a picker offers is locations only, a unit id is refused, and the client's
// region-less `sq:x,y` pick is accepted. The Deathspeaker echo used to offer only UNITS for any Genesis
// spec — it must ask for a location (Hailstriker) or a site (Sinterfee) per the spec's kind.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite, answer, act, actFail, waiveThreshold, giveMana, injectToHand, fillSites } from './helpers'
import { getScript, makeCtx, avatarOf, legalTargetsFor, isDisabled, type GameState, type UnitState } from '../src'
import '../src/cards/scripts/index'

function board(): GameState {
  const g = newGame() as GameState
  keepBoth(g)
  waiveThreshold(g, 0)
  fillSites(g)
  return g
}

describe('Hailstriker Genesis targets a location', () => {
  it('the Genesis picker offers locations only, anchored where Hailstriker lands', () => {
    const g = board()
    const foe = summonCard(g, 1, 'Stygian Archers', 2, 2)
    const av = avatarOf(g, 0)
    const script = getScript('Hailstriker')!
    const anchor = { ...av, x: 2, y: 1, region: 'surface' } as UnitState
    const legal = legalTargetsFor(g, { script, specs: script.genesisTargets!, caster: anchor, player: 0, source: 'Hailstriker' }, [])
    expect(legal.length).toBeGreaterThan(0)
    expect(legal.every((r) => 'square' in r), 'only locations').toBe(true)
    expect(legal.some((r) => 'square' in r && r.square.x === 2 && r.square.y === 2), 'the occupied adjacent location').toBe(true)
    expect(legal.some((r) => 'unit' in r && r.unit === foe.id)).toBe(false)
  })

  it('a unit id is the wrong target type; the region-less location pick the client sends is accepted', () => {
    const g = board()
    const foe = summonCard(g, 1, 'Stygian Archers', 2, 2)
    const cid = injectToHand(g, 0, 'Hailstriker')
    giveMana(g, 0, 10)
    const casterId = g.players[0].avatarUnitId
    expect(actFail(g, 0, { t: 'castSpell', cardId: cid, casterId, at: { x: 2, y: 1, region: 'surface' }, targets: [foe.id] })).toBe('Wrong target type.')
    act(g, 0, { t: 'castSpell', cardId: cid, casterId, at: { x: 2, y: 1, region: 'surface' }, targets: ['sq:2,2'] })
    expect(g.units[foe.id].damage).toBe(1)
    expect(isDisabled(g, g.units[foe.id])).toBe(true)
  })

  it('the Genesis may be skipped (upTo)', () => {
    const g = board()
    const foe = summonCard(g, 1, 'Stygian Archers', 2, 2)
    const cid = injectToHand(g, 0, 'Hailstriker')
    giveMana(g, 0, 10)
    act(g, 0, { t: 'castSpell', cardId: cid, casterId: g.players[0].avatarUnitId, at: { x: 2, y: 1, region: 'surface' }, targets: [] })
    expect(Object.values(g.units).some((u) => u.name === 'Hailstriker')).toBe(true)
    expect(g.units[foe.id].damage).toBe(0)
  })
})

describe('Deathspeaker echo honours the Genesis target kind', () => {
  /** Deathspeaker speaks for `dead`, its echo landing at (2,2) beside an enemy site at (2,3) */
  function deathspeaker(dead: string, setup?: (g: GameState) => void): GameState {
    const g: GameState = newGame(); keepBoth(g); g.turn = 3
    const av = avatarOf(g, 0); av.name = 'Deathspeaker'; av.x = 0; av.y = 0
    waiveThreshold(g, 0)
    g.players[0].mana = 20
    placeSite(g, 0, 'Spire', 2, 2)
    placeSite(g, 1, 'Spire', 2, 3)
    setup?.(g)
    const cid = `c${g.nextId++}`; g.cards[cid] = { id: cid, name: dead, owner: 0 } as any
    g.players[0].cemetery.push(cid)
    getScript('Deathspeaker')!.abilities![0].effect(makeCtx(g, av.id, 0, []))
    answer(g, dead)
    if (g.prompts[0]?.kind === 'chooseSquare' && !/echo —/.test(g.prompts[0].title ?? '')) answer(g, { x: 2, y: 2 })
    return g
  }

  it('Hailstriker: asks for an adjacent LOCATION, and the picked location takes the hail', () => {
    const g = deathspeaker('Hailstriker', (s) => summonCard(s, 1, 'Stygian Archers', 2, 3))
    const foe = Object.values(g.units).find((u) => u.name === 'Stygian Archers')!
    expect(g.prompts[0]?.kind, 'a location pick').toBe('chooseSquare')
    expect(g.prompts[0]?.data.squares).toContainEqual({ x: 2, y: 3 })
    answer(g, { x: 2, y: 3 })
    expect(g.units[foe.id].damage).toBe(1)
    expect(isDisabled(g, g.units[foe.id])).toBe(true)
    expect(Object.values(g.units).some((u) => u.name === 'Hailstriker'), 'the echo faded').toBe(false)
  })

  it('Sinterfee: asks for an adjacent SITE', () => {
    const g = deathspeaker('Sinterfee')
    expect(g.prompts[0]?.kind).toBe('chooseTargets')
    expect(g.prompts[0]?.data.kind).toBe('site')
    const cands: string[] = g.prompts[0]?.data.candidates ?? []
    expect(cands.length).toBeGreaterThan(0)
    expect(cands.every((id) => !!g.sites[id]), 'site ids only').toBe(true)
  })
})
