// The thinking computer scores a turn with its own end-of-turn effects applied, even when the clock cut
// the search short. From a game archived 29 Nov 2026 (Interrogator Reacharound vs the computer's Fire
// Imposter): at death's door, it cast Infernal Legion ("at the end of your turn, deal 3 damage to each
// other adjacent unit") and then walked its avatar next to it. Ending the turn first asks it to order its
// end-of-turn effects; a turn cut off by the clock was scored with that question still open, so the
// Legion's damage never landed in the score, and the move that killed it looked safe.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyAction, avatarOf, cloneState, type PlayerId } from '../src'
import '../src/cards/scripts/index'
import { replayStateAt, type ReplayRecord } from '../../client/src/replay'
import { searchBotAction, resetSearchState, DEFAULT_SEARCH } from '../../client/src/bot_search'

const replay = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'bot-dd-avatar-legion.replay.json'), 'utf8')) as ReplayRecord
const bot = 1 as PlayerId
const position = () => replayStateAt(replay, replay.actions.length)
const intoLegion = { t: 'moveAttack', unitId: 'u94', path: [{ x: 2, y: 2, region: 'surface' }] } as const

describe("the computer's death's-door avatar and its own Infernal Legion", () => {
  it('the position: the avatar is at death\'s door, and walking into c3 dies to the Legion at end of turn', () => {
    const g = position()
    expect(avatarOf(g, bot).deathsDoor).toBe(true)
    expect(Object.values(g.units).some((u) => u.name === 'Infernal Legion' && u.controller === bot)).toBe(true)
    const s = cloneState(g)
    expect(applyAction(s, bot, intoLegion as any).ok).toBe(true)
    expect(applyAction(s, bot, { t: 'endTurn' }).ok).toBe(true)
    expect(s.prompts[0]?.kind).toBe('orderCards') // "Order your end-of-turn effects"
    expect(applyAction(s, bot, { t: 'prompt', promptId: s.prompts[0].id, choice: [0, 1] } as any).ok).toBe(true)
    expect(s.winner).toBe(0)
  })

  it('the search does not make that move, even on a short clock', () => {
    for (const timeBudgetMs of [300, 1500]) {
      resetSearchState()
      const a: any = searchBotAction(position(), bot, { ...DEFAULT_SEARCH, timeBudgetMs })
      const intoC3 = a.t === 'moveAttack' && a.unitId === 'u94' && a.path?.some((p: any) => p.x === 2 && p.y === 2)
      expect(intoC3, `${timeBudgetMs} ms: ${JSON.stringify(a)}`).toBe(false)
    }
  })
})
