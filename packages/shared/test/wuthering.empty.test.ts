// Wuthering Heights and River Rapids are offered only when they can move someone: the Thinking bot used
// to "use" an empty Wuthering Heights (nothing happened), found by the disagreement report (Dec 2026).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, summonCard, actFail, act } from './helpers'

describe('site abilities with no one to move', () => {
  it('Wuthering Heights cannot be used while nobody stands on it', () => {
    const g = newGame(); keepBoth(g)
    const wh = placeSite(g, 0, 'Wuthering Heights', 1, 1)
    placeSite(g, 0, 'Mountain Peaks', 2, 1)
    expect(actFail(g, 0, { t: 'activate', sourceId: wh.id, ability: 'gust' })).toMatch(/can't use that/)
    summonCard(g, 0, 'Sissi Marksmen', 1, 1)
    act(g, 0, { t: 'activate', sourceId: wh.id, ability: 'gust' })
    expect(g.prompts[0]?.kind).toBe('chooseTargets')
  })

  it('River Rapids cannot be used while no minion rides the Rivers', () => {
    const g = newGame(); keepBoth(g)
    const rr = placeSite(g, 0, 'River Rapids', 1, 1)
    expect(actFail(g, 0, { t: 'activate', sourceId: rr.id, ability: 'rapids' })).toMatch(/can't use that/)
    summonCard(g, 0, 'Sissi Marksmen', 1, 1)
    act(g, 0, { t: 'activate', sourceId: rr.id, ability: 'rapids' })
    expect(g.prompts[0]?.kind).toBe('chooseTargets')
  })
})
