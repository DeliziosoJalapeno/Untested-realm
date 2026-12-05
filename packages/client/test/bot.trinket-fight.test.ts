// The user's Torshammar Trinket habit (disagreement report, Dec 2026): "if we both have 2 power units, I'm
// trying to keep my unit alive and win fights". The Thinking bot never weighed casting the Trinket (in all
// 56 of the user's casts it was outside the search's shortlist): on its own the cast only spends a mana,
// so it was ranked below everything else and cut before the attack it sets up was seen.
import { describe, it, expect } from 'vitest'
import { applyAction, avatarOf, type Action } from '@sorcery/shared'
import { newGame, keepBoth, summonCard, injectToHand, giveMana, waiveThreshold, placeSite } from '../../shared/test/helpers'
import { searchBotAction, searchBotNeedsToAct, resetSearchState, DEFAULT_SEARCH } from '../src/bot_search'

describe('the search sees a pump artifact win an even fight', () => {
  it('casts Torshammar Trinket on its 2-power minion, then wins the fight with the enemy 2-power minion', () => {
    resetSearchState()
    const g = newGame(42, 0)
    keepBoth(g)
    const myAv = avatarOf(g, 0); myAv.x = 0; myAv.y = 0
    const foeAv = avatarOf(g, 1); foeAv.x = 4; foeAv.y = 3
    for (const [x, y] of [[0, 0], [1, 0], [2, 0], [2, 1]]) placeSite(g, 0, 'Spire', x, y)
    placeSite(g, 1, 'Spire', 4, 3)
    const mine = summonCard(g, 0, 'Snow Leopard', 2, 0); mine.enteredTurn = -1
    const theirs = summonCard(g, 1, 'Wild Boars', 2, 1); theirs.enteredTurn = -1
    giveMana(g, 0, 1); waiveThreshold(g, 0); injectToHand(g, 0, 'Torshammar Trinket')

    const cfg = { ...DEFAULT_SEARCH, timeBudgetMs: 8000 }
    const acts: string[] = []
    for (let steps = 0; steps < 40 && g.phase !== 'over' && g.activePlayer === 0; steps++) {
      if (!searchBotNeedsToAct(g, 0)) break
      const a: Action = searchBotAction(g, 0, cfg)
      acts.push(a.t === 'castSpell' ? 'cast:' + g.cards[(a as any).cardId]?.name : a.t)
      if (!applyAction(g, 0, a).ok || a.t === 'endTurn') break
    }
    expect(acts).toContain('cast:Torshammar Trinket')
    expect(g.units[theirs.id], 'the enemy Wild Boars died').toBeUndefined()
    expect(g.units[mine.id], 'my Snow Leopard survived').toBeTruthy()
  })
})
