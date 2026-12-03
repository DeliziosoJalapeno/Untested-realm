// A card that "may be cast from the cemetery" (The Hexham Haunts) keeps its Cast button in the cemetery
// viewer when it can't be cast right now: disabled, with the reason, instead of vanishing (which read as
// "this card can't be cast from the cemetery"). Clicking the card itself casts it too.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { board, inject } from './domaudit'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

function withHexhamInCemetery(mana: number) {
  const g: any = board()
  const id = inject(g, 0, 'The Hexham Haunts')
  g.players[0].hand = g.players[0].hand.filter((x: string) => x !== id)
  g.players[0].cemetery.push(id)
  g.players[0].mana = mana
  const h = new GameHarness(g).mount()
  active = h
  h.click(h.container.querySelector('.playerbar.me [data-cempile]')!)
  h.rerender()
  return { g, h, id }
}

describe('casting The Hexham Haunts from the cemetery', () => {
  it('short of mana: the Cast button stays, disabled, and says why', () => {
    const { h, id } = withHexhamInCemetery(1)
    expect(h.container.querySelector(`[data-cast-cemetery="${id}"]`), 'no live Cast button').toBeNull()
    const blocked = h.container.querySelector(`[data-cast-cemetery-blocked="${id}"]`) as HTMLButtonElement
    expect(blocked, 'a disabled Cast button').not.toBeNull()
    expect(blocked.disabled).toBe(true)
    expect(h.container.querySelector(`[data-cast-why="${id}"]`)?.textContent).toMatch(/mana/i)
  })

  it('with the mana: clicking the card itself starts the cast', () => {
    const { g, h, id } = withHexhamInCemetery(9)
    const card = h.container.querySelector(`[data-cast-cemetery="${id}"]`)!.closest('.handcard')!
    h.click(card)
    h.rerender()
    const sq = h.container.querySelector('[data-clickable="1"][data-sq]') as HTMLElement
    expect(sq, 'it asks where to cast it').not.toBeNull()
    h.click(sq)
    h.rerender()
    expect(h.drifts).toEqual([])
    expect(g.players[0].cemetery.includes(id), 'it left the cemetery').toBe(false)
    expect(Object.values(g.units).some((u: any) => u.name === 'The Hexham Haunts' && u.region === 'underground'), 'cast burrowed').toBe(true)
  })
})
