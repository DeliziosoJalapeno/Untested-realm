// River of Flame is a Fire Spellcaster SITE. Casting Wildfire ("atop a single site nearby") through it,
// "nearby" is measured from the River, not the Avatar: a highlighted site near the River but far from
// the Avatar must accept the click and conjure the fire there.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import { hotseatViewpoint } from '../src/App'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

describe('Wildfire cast through River of Flame', () => {
  it('a site nearby the River (not the Avatar) is clickable and conjures the Wildfire there', () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    const avatar = Object.values(g.units).find((u: any) => u.isAvatar && u.controller === me) as any
    const sites = Object.values(g.sites) as any[]
    // the River: a site of yours with a neighbour that is NOT nearby the Avatar
    let river: any = null, spot: any = null
    for (const s of sites) {
      if (cheb(s, avatar) < 2) continue
      const n = sites.find((o) => o !== s && cheb(o, s) === 1 && cheb(o, avatar) >= 2)
      if (n) { river = s; spot = n; break }
    }
    expect(river && spot, 'board has a River spot away from the Avatar').toBeTruthy()
    river.name = 'River of Flame'; g.cards[river.cardId] = { ...g.cards[river.cardId], name: 'River of Flame' }
    river.controller = me; river.owner = me

    const wf = `cwf${g.nextId++}`; g.cards[wf] = { id: wf, name: 'Wildfire', owner: me }
    g.players[me].hand.push(wf)
    g.players[me].mana = 20
    g.flow = { ...(g.flow ?? {}), noThreshold: { [me]: g.turn } }

    const h = new GameHarness(g).mount(); active = h
    h.click(h.container.querySelector('[data-hand][data-card="Wildfire"]') as HTMLElement)
    h.rerender()
    // choose the River as the caster
    const riverEl = h.container.querySelector(`[data-site="${river.id}"]`) as HTMLElement
    expect(h.container.querySelector('[data-modebanner="chooseCaster"]'), 'caster picker opened').toBeTruthy()
    h.click(riverEl)
    h.rerender()
    // the spot near the River is highlighted, and clicking it places the Wildfire
    const sq = h.container.querySelector(`.square[data-sq="${spot.x},${spot.y}"]`) as HTMLElement
    expect(sq.className, 'the spot near the River is highlighted').toMatch(/hl-place/)
    h.click(h.container.querySelector(`[data-site="${spot.id}"]`) ?? sq)
    h.rerender()
    while (g.prompts.length && g.prompts[0].kind === 'chooseOption') { // a site caster may ask which region it casts from
      h.send({ t: 'answerPrompt', promptId: g.prompts[0].id, answer: g.prompts[0].data.options[0] } as any); h.rerender()
    }
    const fire = Object.values(g.auras).find((a: any) => a.name === 'Wildfire') as any
    expect(fire, 'Wildfire was conjured').toBeTruthy()
    expect(fire.squares[0]).toEqual({ x: spot.x, y: spot.y })
  })
})
