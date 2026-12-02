// Scatter pushes everything at the target location "one at a time" — in the CASTER's order: with several
// things there, they click on the board which one goes next, then choose where it goes. Every kind of thing
// must be clickable for that pick: a minion, an Avatar, a ground artifact, a carried artifact (it rides its
// bearer, so the click picks the bearer), a single-site aura and a 2×2 aura. The location is ONE square in
// the caster's region: what is beneath the site and a wall on its border are not pushed.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { board, usummon } from './domaudit'
import { getScript, makeCtx, aura2x2Squares, type GameState } from '@sorcery/shared'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

// board(): player 0's Rustic Villages at (2,0) (2,1) (3,1) (1,1); player 1's at (2,3) (2,2) (3,2)
const AT = { x: 2, y: 1 }
type Ids = { foe: string; avatar: string; bearer: string; carried: string; ground: string; fire: string; rain: string; wall: string; mole: string; buried: string }

function scatterAll(): { h: GameHarness; ids: Ids } {
  const g = board()
  const avatar = g.players[0].avatarUnitId
  Object.assign(g.units[avatar], AT)
  const foe = usummon(g, 1, 'Stygian Archers', AT.x, AT.y)
  const bearer = usummon(g, 0, 'Bone Jumble', AT.x, AT.y)
  const mole = usummon(g, 1, 'Bone Jumble', AT.x, AT.y)
  g.units[mole].region = 'underground' // beneath the site: another location
  const art = (id: string, carriedBy: string | null, region = g.units[avatar].region) => {
    g.cards[`c${id}`] = { id: `c${id}`, name: 'Poisonous Dagger', owner: 0 } as any
    g.artifacts[id] = { id, cardId: `c${id}`, name: 'Poisonous Dagger', conjuredBy: 0, x: AT.x, y: AT.y, region, carriedBy, tapped: false } as any
  }
  art('acarried', bearer)
  g.units[bearer].carrying = ['acarried']
  art('aground', null)
  art('aburied', null, 'underground')
  const aura = (id: string, name: string, extra: object) => {
    g.cards[`c${id}`] = { id: `c${id}`, name, owner: 0 } as any
    g.auras[id] = { id, cardId: `c${id}`, name, controller: 0, squares: [], ...extra } as any
  }
  aura('rfire', 'Wildfire', { squares: [AT] })
  aura('rrain', 'Acid Rain', { squares: aura2x2Squares(AT, false), anchor: AT })
  aura('rwall', 'Wall of Fire', { squares: [AT], edge: { a: AT, b: { x: 2, y: 2 } } })
  getScript('Scatter')!.onCast!(makeCtx(g, avatar, 0, [{ square: { ...AT, region: 'surface' } }] as any, undefined, undefined, undefined, undefined, 'Scatter'))
  const h = new GameHarness(g as GameState).mount(); active = h
  return { h, ids: { foe, avatar, bearer, carried: 'acarried', ground: 'aground', fire: 'rfire', rain: 'rrain', wall: 'rwall', mole, buried: 'aburied' } }
}

/** click `el`, then the next question must be where THAT thing is pushed */
function expectPushOf(h: GameHarness, el: Element | null, name: string) {
  expect(el, `${name} is on the board`).not.toBeNull()
  h.click(el!)
  h.rerender()
  expect(h.drifts, 'the engine accepted the pick').toEqual([])
  expect(h.state.prompts[0]?.kind).toBe('chooseSquare')
  expect(h.state.prompts[0]?.title).toBe(`Scatter: where is ${name} pushed?`)
}
const auraEl = (h: GameHarness, id: string) =>
  h.container.querySelector(`[data-aura-hit="${id}"]`) ?? h.container.querySelector(`[data-aura="${id}"].aura-selectable`)

describe('Scatter: the caster picks what is pushed next, on the board', () => {
  it('with several things there, it first asks which is pushed next, offering everything at the location', () => {
    const { h, ids } = scatterAll()
    const p = h.state.prompts[0]
    expect(p?.kind).toBe('chooseTargets')
    expect(h.container.querySelector('[data-promptbox="chooseTargets"]')?.textContent).toMatch(/click a unit, artifact or aura on the board/)
    // every unit there in the caster's region (the board's own Foot Soldier too), the ground artifact and the
    // two auras — not the carried artifact (it rides its bearer), nothing underground, nor the wall on the border
    const region = h.state.units[ids.avatar].region
    const units = Object.values(h.state.units).filter((u) => u.x === AT.x && u.y === AT.y && u.region === region).map((u) => u.id)
    expect(units).toEqual(expect.arrayContaining([ids.foe, ids.avatar, ids.bearer]))
    expect([...(p!.data as any).candidates].sort()).toEqual([...units, ids.ground, ids.fire, ids.rain].sort())
    for (const off of [ids.mole, ids.buried, ids.wall, ids.carried]) expect((p!.data as any).candidates).not.toContain(off)
  })

  it('a minion', () => { const { h, ids } = scatterAll(); expectPushOf(h, h.container.querySelector(`[data-unit="${ids.foe}"]`), 'Stygian Archers') })
  it('an Avatar', () => { const { h, ids } = scatterAll(); expectPushOf(h, h.container.querySelector(`[data-unit="${ids.avatar}"]`), h.state.units[ids.avatar].name) })
  it('a ground artifact', () => { const { h, ids } = scatterAll(); expectPushOf(h, h.container.querySelector(`.ground-art[data-artifact="${ids.ground}"]`), 'Poisonous Dagger') })
  it('a carried artifact picks its bearer (it rides along)', () => { const { h, ids } = scatterAll(); expectPushOf(h, h.container.querySelector(`.carriedart[data-artifact="${ids.carried}"]`), 'Bone Jumble') })
  it('a single-site aura', () => { const { h, ids } = scatterAll(); expectPushOf(h, auraEl(h, ids.fire), 'Wildfire') })
  it('a 2×2 aura', () => { const { h, ids } = scatterAll(); expectPushOf(h, auraEl(h, ids.rain), 'Acid Rain') })

  it('after a push, the order question comes back for what is left', () => {
    const { h, ids } = scatterAll()
    expectPushOf(h, h.container.querySelector(`[data-unit="${ids.foe}"]`), 'Stygian Archers')
    h.click(h.container.querySelector('[data-sq="2,2"]')!)
    h.rerender()
    expect(h.drifts).toEqual([])
    expect(h.state.units[ids.foe]).toMatchObject({ x: 2, y: 2 })
    const p = h.state.prompts[0]
    expect(p?.kind).toBe('chooseTargets')
    expect((p!.data as any).candidates).not.toContain(ids.foe)
  })
})
