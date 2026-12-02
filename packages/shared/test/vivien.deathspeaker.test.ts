// Vivien borrows Deathspeaker's "banish a dead minion → cast a copy" ability. The ability's prompt chain
// (speak → speakAt → speakGenesis) must resolve on DEATHSPEAKER's conts at every depth, although the
// source unit is Vivien — it used to crash at the 2nd prompt with "No continuation script:Vivien the
// Enchantress:speakAt". Driven through the real activate/prompt actions (and the bot's legal answers).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, summonCard, answer, act, waiveThreshold } from './helpers'
import { avatarOf, applyAction, canActivate, findCard, type GameState, type UnitState } from '../src'
import { legalActions } from '../src/bot/moves'
import '../src/cards/scripts/index'

function setup() {
  const g: GameState = newGame(); keepBoth(g); g.turn = 3
  // the lender: the OPPONENT's avatar is a Deathspeaker ("all Avatars … in the realm")
  const lender = avatarOf(g, 1); lender.name = 'Deathspeaker'; lender.x = 4; lender.y = 3
  waiveThreshold(g, 0)
  g.players[0].mana = 20
  // two controlled sites → the echo's landing square is a real choice (the speakAt prompt)
  placeSite(g, 0, 'Spire', 2, 2)
  placeSite(g, 0, 'Spire', 1, 2)
  const viv = summonCard(g, 0, 'Vivien the Enchantress', 1, 2) as UnitState
  viv.enteredTurn = 0
  // Gargantula lies dead; an enemy minion sits adjacent to (2,2) for its drag-Genesis (speakGenesis)
  const cid = `c${g.nextId++}`; g.cards[cid] = { id: cid, name: 'Gargantula', owner: 0 } as any
  g.players[0].cemetery.push(cid)
  const prey = summonCard(g, 1, 'Bone Jumble', 2, 3)
  return { g, viv, cid, prey }
}

describe('Vivien uses a borrowed Deathspeaker ability end to end', () => {
  it('every prompt of the chain routes to Deathspeaker; the echo summons, drags, and is banished', () => {
    const { g, viv, cid, prey } = setup()
    // a second dead minion keeps the ability available after the echo, so the re-use check is the once-per-turn one
    const other = `c${g.nextId++}`; g.cards[other] = { id: other, name: 'Foot Soldiers', owner: 0 } as any
    g.players[0].cemetery.push(other)
    expect(canActivate(g, 0, viv.id, 'speak'), 'Vivien offers the borrowed ability').toBeNull()

    act(g, 0, { t: 'activate', sourceId: viv.id, ability: 'speak' })
    expect(g.prompts[0]?.cont).toBe('script:Deathspeaker:speak')
    answer(g, 'Gargantula')
    expect(g.prompts[0]?.kind).toBe('chooseSquare')
    expect(g.prompts[0]?.cont, 'the 2nd prompt still routes to the lender').toBe('script:Deathspeaker:speakAt')
    answer(g, { x: 2, y: 2 })
    expect(g.prompts[0]?.cont, 'the 3rd prompt too').toBe('script:Deathspeaker:speakGenesis')
    expect(g.prompts[0]?.data.candidates).toContain(prey.id)
    answer(g, [prey.id])

    expect(prey.x).toBe(2); expect(prey.y).toBe(2)
    expect(prey.disabled, "the echo's Genesis cocooned the prey").toBe(true)
    expect(Object.values(g.units).some((u) => u.name === 'Gargantula'), 'the echo is gone').toBe(false)
    expect(g.players[0].banished).toContain(cid)
    // cost: Vivien's controller pays the copied minion's cost (not on Death's Door)
    expect(g.players[0].mana).toBe(20 - (findCard('Gargantula')!.cost ?? 0))
    // the once-per-turn use is tracked on VIVIEN
    expect(g.units[viv.id].usedThisTurn.speak).toBe(1)
    expect(canActivate(g, 0, viv.id, 'speak')).toMatch(/already used/i)
  })

  it("is free when Vivien's CONTROLLER is on Death's Door (the player, not the speaking unit)", () => {
    const { g, viv, prey } = setup()
    avatarOf(g, 0).deathsDoor = true
    act(g, 0, { t: 'activate', sourceId: viv.id, ability: 'speak' })
    answer(g, 'Gargantula')
    answer(g, { x: 2, y: 2 })
    answer(g, [prey.id])
    expect(g.players[0].mana, 'cast for (0)').toBe(20)
    expect(g.units[viv.id].usedThisTurn.speak).toBe(1)
  })

  it("the lender's own Death's Door doesn't make Vivien's echo free", () => {
    const { g, viv, prey } = setup()
    avatarOf(g, 1).deathsDoor = true
    act(g, 0, { t: 'activate', sourceId: viv.id, ability: 'speak' })
    answer(g, 'Gargantula')
    answer(g, { x: 2, y: 2 })
    answer(g, [prey.id])
    expect(g.players[0].mana).toBe(20 - (findCard('Gargantula')!.cost ?? 0))
  })

  it('the bot can answer every prompt of the chain with its legal actions', () => {
    const { g, viv, cid } = setup()
    const activate = legalActions(g, 0).find((a) => a.t === 'activate' && a.sourceId === viv.id && a.ability === 'speak')
    expect(activate, 'the bot sees the borrowed ability').toBeDefined()
    act(g, 0, activate!)
    let guard = 0
    while (g.prompts.length && guard++ < 10) {
      const answers = legalActions(g, g.prompts[0].player).filter((a) => a.t === 'prompt')
      expect(answers.length).toBeGreaterThan(0)
      // every legal answer resolves cleanly (no "No continuation …")
      for (const a of answers) {
        const res = applyAction(structuredClone(g), g.prompts[0].player, a)
        expect(res.error ?? null, `${g.prompts[0].cont} answer ${JSON.stringify((a as any).choice)}`).toBeNull()
      }
      act(g, g.prompts[0].player, answers.find((a) => (a as any).choice !== null && !(Array.isArray((a as any).choice) && !(a as any).choice.length)) ?? answers[0])
    }
    expect(g.prompts.length).toBe(0)
    expect(g.players[0].banished).toContain(cid)
    expect(g.units[viv.id].usedThisTurn.speak).toBe(1)
  })
})
