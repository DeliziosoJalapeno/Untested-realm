// Sinkhole ("Sacrifice Sinkhole → Destroy a nearby site") next to an enemy Troll Bridge. The search
// bot never generated it at all: a site's ability needs its target in the action, and targets were only
// filled in for units' abilities. And the trade itself scored exactly even (a site each), so nothing made
// a Troll Bridge in the way worth removing. Both bots now use it, on the bridge.
import { describe, it, expect } from 'vitest'
import { board, expandActions, explainEval, applyAction, type GameState } from '@sorcery/shared'
import { botAction } from '../src/bot'
import { searchBotAction, DEFAULT_SEARCH } from '../src/bot_search'
import '../../shared/src/cards/scripts/index'

/** board() with player 0's (2,1) a Sinkhole and player 1's (2,2) a Troll Bridge right in front of it.
 *  Sites get real `s…` ids (board()'s fixture ids don't parse as site targets). */
function sinkholeBoard(): GameState {
  const g = board() as any
  const at = (p: number, x: number, y: number) => Object.values(g.sites).find((s: any) => s.controller === p && s.x === x && s.y === y) as any
  const sink = at(0, 2, 1), bridge = at(1, 2, 2)
  sink.name = g.cards[sink.cardId].name = 'Sinkhole'
  bridge.name = g.cards[bridge.cardId].name = 'Troll Bridge'
  let n = 910
  for (const s of Object.values(g.sites) as any[]) {
    const id = s === sink ? 's900' : s === bridge ? 's901' : `s${n++}`
    delete g.sites[s.id]; s.id = id; g.sites[id] = s
  }
  return g
}
const COLLAPSE = { t: 'activate', sourceId: 's900', ability: 'collapse', targets: ['s901'] }

/** the bot's actions until it ends its turn */
function playTurn(pick: (g: GameState) => any): any[] {
  const g = sinkholeBoard(), out: any[] = []
  for (let i = 0; i < 25; i++) {
    const a = pick(g)
    if (a.t === 'endTurn' || a.t === 'pass') break
    out.push(a)
    if (!(applyAction(g, 0, a) as any).ok) break
  }
  return out
}

describe('bot: Sinkhole against an enemy Troll Bridge', () => {
  it('the search bot generates it (and never aims Sinkhole at itself)', () => {
    const acts = expandActions(sinkholeBoard(), 0).map((e) => e.action as any).filter((a) => a.t === 'activate' && a.ability === 'collapse')
    expect(acts).toContainEqual(COLLAPSE)
    expect(acts.some((a) => a.targets[0] === 's900')).toBe(false)
  })

  it('removing the bridge scores better than leaving it', () => {
    const before = sinkholeBoard(), after = sinkholeBoard()
    expect((applyAction(after, 0, COLLAPSE as any) as any).ok).toBe(true)
    expect(explainEval(before, 0).terms.hostileSite).toBeLessThan(0)
    expect(explainEval(after, 0).total).toBeGreaterThan(explainEval(before, 0).total)
  })

  it('both bots use it on the bridge during their turn', () => {
    expect(playTurn((g) => searchBotAction(g, 0, { ...DEFAULT_SEARCH, timeBudgetMs: 800 }))).toContainEqual(COLLAPSE)
    expect(playTurn((g) => botAction(g, 0))).toContainEqual(COLLAPSE)
  })
})
