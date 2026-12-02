// Legion of Gall's Genesis asks "whose collection?". The eval can't tell the answers apart (a collection ban
// changes nothing on the board), so the bot used to take the first option and banish its OWN cards. The
// prompt names the computer's answer (data.botChoice) and both bots always raid the opponent.
import { describe, it, expect } from 'vitest'
import { board, getScript, makeCtx, type GameState } from '@sorcery/shared'
import { botAction } from '../src/bot'
import { searchBotAction } from '../src/bot_search'

function gallPrompt(): GameState {
  const g = board()
  getScript('Legion of Gall')!.genesis!(makeCtx(g, g.players[0].avatarUnitId, 0, []))
  return g
}

describe('bot: Legion of Gall raids the opponent', () => {
  it('the prompt names the computer answer', () => {
    expect((gallPrompt().prompts[0]!.data as any).botChoice).toBe("your opponent's")
  })

  it('the procedural bot picks the opponent', () => {
    const g = gallPrompt()
    expect(botAction(g, 0)).toMatchObject({ t: 'prompt', choice: "your opponent's" })
  })

  it('the search bot picks the opponent', () => {
    const g = gallPrompt()
    expect(searchBotAction(g, 0)).toMatchObject({ t: 'prompt', choice: "your opponent's" })
  })
})
