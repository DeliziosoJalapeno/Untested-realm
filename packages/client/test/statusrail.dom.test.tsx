// The status column on the desktop game screen: the opponent's card at the top and yours at the bottom,
// each with life, mana (left / this turn's total), all four thresholds and the decks; the opponent's
// hand as one card back per card, with the count beside it.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import { hotseatViewpoint } from '../src/App'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

describe('the status column', () => {
  it("shows both players' life, mana and thresholds, and the opponent's hand card by card", () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    const opp = 1 - me
    g.players[me].mana = 2; g.flow = { ...(g.flow ?? {}), manaSpent: { [me]: 1, [opp]: 0 } }
    g.units[g.players[opp].avatarUnitId].life = 4
    const oppHand = g.players[opp].hand.length
    const h = new GameHarness(g).mount(); active = h
    const card = (who: 'me' | 'opp') => h.container.querySelector(`[data-status="${who}"]`) as HTMLElement
    expect(card('me')).toBeTruthy()
    expect(card('opp')).toBeTruthy()
    expect(card('me').querySelector('[data-mana]')?.textContent).toBe('2/3')
    expect(card('opp').querySelector('[data-life]')?.textContent).toBe('4')
    expect(card('opp').querySelector('.sc-life')?.classList.contains('low')).toBe(true)
    expect(card('me').querySelectorAll('.sc-el')).toHaveLength(4)
    expect(card('opp').querySelector('[data-hand-count]')?.textContent).toBe(String(oppHand))
    expect(card('opp').querySelectorAll('.sc-back')).toHaveLength(Math.min(oppHand, 10))
    // the bars beside the board don't repeat it: the column is the one place to read it
    expect(h.container.querySelector('.d-leftmenu.status-rail [data-status="opp"]')).toBeTruthy()
  })
})
