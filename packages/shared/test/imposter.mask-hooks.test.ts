// A masked Imposter gains the mask's abilities — including passive and triggered ones that aren't
// activated abilities: Avatar of Earth's +1 power per nearby earth site, Realm-Eater devouring sites.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite } from './helpers'
import { getScript, makeCtx, avatarOf, effAttack, type GameState } from '../src'
import '../src/cards/scripts/index'

function mask(g: GameState, seat: 0 | 1, name: string) {
  const av = avatarOf(g, seat)!
  av.name = 'Imposter'
  g.flow = g.flow ?? {}
  ;(g.flow as any).imposterMask = { ...((g.flow as any).imposterMask ?? {}), [seat]: name }
  return av
}

describe('Imposter wears passive and triggered mask abilities', () => {
  it('masked as Avatar of Earth: +1 power per nearby earth site, lost when the mask cracks', () => {
    const g = newGame(42, 0) as GameState; keepBoth(g)
    const av = mask(g, 0, 'Avatar of Earth')
    const base = effAttack(g, av)
    placeSite(g, 0, 'Bedrock', av.x, av.y)
    placeSite(g, 0, 'Avalon', av.x + 1, av.y)
    const withMask = effAttack(g, av)
    expect(withMask - base).toBe(2)
    delete (g.flow as any).imposterMask[0]
    expect(effAttack(g, av)).toBe(withMask - 2)
  })

  it('an unmasked Imposter gets nothing from earth sites', () => {
    const g = newGame(42, 0) as GameState; keepBoth(g)
    const av = avatarOf(g, 0)!; av.name = 'Imposter'
    const base = effAttack(g, av)
    placeSite(g, 0, 'Bedrock', av.x, av.y)
    expect(effAttack(g, av)).toBe(base)
  })

  it('masked as Realm-Eater: a site it strikes is devoured', () => {
    const g = newGame(42, 0) as GameState; keepBoth(g)
    const av = mask(g, 0, 'Realm-Eater')
    const site = placeSite(g, 1, 'Avalon', av.x + 1, av.y)
    getScript('Imposter')!.onStrikeSite!(makeCtx(g, av.id, 0, []), site.id)
    expect(g.sites[site.id]?.isRubble ?? true).toBe(true)
    expect(av.counters?.mustDigest).toBe(1)
    // FAQ: the immobilize is an ongoing effect — losing the mask before digesting keeps it
    expect(getScript('Imposter')!.selfKeywords!(g, av)).toContain('immobile')
    delete (g.flow as any).imposterMask[0]
    expect(getScript('Imposter')!.selfKeywords!(g, av), 'still immobile without the mask').toContain('immobile')
  })
})
