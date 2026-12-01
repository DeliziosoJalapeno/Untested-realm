// The Imposter's mask: "(3) → Banish an Avatar from your collection to mask yourself. Gain their abilities
// until damaged or until you put on a new mask." The Fast bot never used it (it only activates untargeted
// abilities whose label reads as a gain), and nothing valued wearing one. Now both bots weigh what each mask
// is worth on the board (bot/imposter.ts), the Fast bot masks when one is worth it and picks that face, and
// the search bot scores the mask it wears and doesn't swap one still on.
import { describe, it, expect } from 'vitest'
import { boardWithAvatar, place, applyAction, expandActions, explainEval, maskWorth, maskChoices, type GameState } from '@sorcery/shared'
import { botAction } from '../src/bot'
import '../../shared/src/cards/scripts/index'

/** player 0's Imposter, five sites, an empty hand and its tap spent: nothing to do but abilities */
function imposterBoard(collection: Record<string, number> = { Sorcerer: 1, 'Avatar of Air': 1, Pathfinder: 1 }): GameState {
  const g = boardWithAvatar('Imposter') as any
  place(g, 0, 'Rustic Village', 3, 0)
  g.players[0].collection = { ...collection }
  g.players[0].hand = []
  g.players[0].mana = 5
  g.units[g.players[0].avatarUnitId].tapped = true
  return g
}
const avatarId = (g: GameState) => g.players[0].avatarUnitId

describe('the Imposter mask', () => {
  it('values each mask by the board', () => {
    const g = imposterBoard()
    expect(maskWorth(g, 0, 'Sorcerer')).toBeGreaterThan(maskWorth(g, 0, 'Avatar of Air'))
    expect(maskWorth(g, 0, 'Archimago'), 'no magics in the cemetery: nothing to copy').toBe(0)
    expect(maskChoices(g, 0).map((c) => c.name)[0]).toBe('Sorcerer')
  })

  it('the Fast bot masks when one is worth it, wears the best face, and keeps it on', () => {
    const g = imposterBoard()
    const a: any = botAction(g, 0)
    expect(a).toMatchObject({ t: 'activate', sourceId: avatarId(g), ability: 'imposter:mask' })
    expect((applyAction(g, 0, a) as any).ok).toBe(true)
    const answer: any = botAction(g, 0)
    expect(answer.t).toBe('prompt')
    expect((applyAction(g, 0, answer) as any).ok).toBe(true)
    expect(g.flow?.imposterMask?.[0]).toBe('Sorcerer')
    // masked: no second mask while this one holds
    const next: any = botAction(g, 0)
    expect(next.ability).not.toBe('imposter:mask')
  })

  it('the Fast bot keeps its (3) when no mask would do anything here', () => {
    const g = imposterBoard({ Pathfinder: 1 })
    expect((botAction(g, 0) as any).ability).not.toBe('imposter:mask')
  })

  it('the search bot scores the mask it wears and does not swap one still on', () => {
    const bare = imposterBoard(), masked = imposterBoard()
    masked.flow = { ...(masked.flow ?? {}), imposterMask: { 0: 'Sorcerer' } } as any
    expect(explainEval(masked, 0).terms.imposterMask).toBeGreaterThan(0)
    expect(explainEval(masked, 0).total).toBeGreaterThan(explainEval(bare, 0).total)
    const has = (g: GameState) => expandActions(g, 0).some((e) => (e.action as any).ability === 'imposter:mask')
    expect(has(bare)).toBe(true)
    expect(has(masked)).toBe(false)
  })
})
