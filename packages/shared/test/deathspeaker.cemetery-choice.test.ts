// Deathspeaker banishes "a dead minion" from either cemetery. When copies of the same minion lie in BOTH
// cemeteries, the player chooses which copy is banished: the minion is offered once per cemetery.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, answer, waiveThreshold } from './helpers'
import { getScript, makeCtx, avatarOf, type GameState, type PlayerId } from '../src'
import '../src/cards/scripts/index'

function deathspeakerBoard(): GameState {
  const g: GameState = newGame(); keepBoth(g); g.turn = 3
  const av = avatarOf(g, 0); av.name = 'Deathspeaker'; av.x = 0; av.y = 0
  waiveThreshold(g, 0)
  g.players[0].mana = 20
  placeSite(g, 0, 'Spire', 2, 2)
  return g
}
function bury(g: GameState, owner: PlayerId, name: string): string {
  const cid = `c${g.nextId++}`; g.cards[cid] = { id: cid, name, owner } as any
  g.players[owner].cemetery.push(cid)
  return cid
}
function speak(g: GameState): void {
  getScript('Deathspeaker')!.abilities![0].effect(makeCtx(g, avatarOf(g, 0).id, 0, []))
}

describe('Deathspeaker: choosing which cemetery copy to banish', () => {
  it('a minion in both cemeteries is offered per cemetery; the opponent\'s copy is banished to its owner\'s pile', () => {
    const g = deathspeakerBoard()
    const mine = bury(g, 0, 'Bone Jumble')
    const theirs = bury(g, 1, 'Bone Jumble')
    speak(g)
    expect(g.prompts[0]?.kind).toBe('chooseOption')
    const options: string[] = g.prompts[0]?.data.options
    expect(options).toEqual(expect.arrayContaining(['Bone Jumble (your cemetery)', "Bone Jumble (opponent's cemetery)"]))
    expect(options).not.toContain('Bone Jumble')
    answer(g, "Bone Jumble (opponent's cemetery)")
    if (g.prompts[0]?.kind === 'chooseSquare') answer(g, { x: 2, y: 2 })
    expect(g.prompts.length).toBe(0)
    expect(g.players[1].cemetery, 'the opponent\'s copy left their cemetery').not.toContain(theirs)
    expect(g.players[1].banished, 'banished to its owner\'s pile').toContain(theirs)
    expect(g.players[0].cemetery, 'your copy stays').toContain(mine)
    expect(g.players[0].banished).not.toContain(mine)
    expect(avatarOf(g, 0).usedThisTurn.speak, 'the use is spent').toBe(1)
  })

  it('choosing your own copy leaves the opponent\'s', () => {
    const g = deathspeakerBoard()
    const mine = bury(g, 0, 'Bone Jumble')
    const theirs = bury(g, 1, 'Bone Jumble')
    speak(g)
    answer(g, 'Bone Jumble (your cemetery)')
    if (g.prompts[0]?.kind === 'chooseSquare') answer(g, { x: 2, y: 2 })
    expect(g.players[0].banished).toContain(mine)
    expect(g.players[1].cemetery).toContain(theirs)
  })

  it('a minion in only one cemetery is offered by name, with no cemetery choice', () => {
    const g = deathspeakerBoard()
    const theirs = bury(g, 1, 'Bone Jumble')
    speak(g)
    expect(g.prompts[0]?.data.options).toEqual(['Bone Jumble'])
    answer(g, 'Bone Jumble')
    if (g.prompts[0]?.kind === 'chooseSquare') answer(g, { x: 2, y: 2 })
    expect(g.prompts.length).toBe(0)
    expect(g.players[1].banished).toContain(theirs)
  })

  it('the chosen copy is re-checked at the commit: gone from that cemetery → nothing is banished', () => {
    const g = deathspeakerBoard()
    placeSite(g, 0, 'Spire', 3, 2) // two landing squares, so the square prompt stays open
    const mine = bury(g, 0, 'Bone Jumble')
    const theirs = bury(g, 1, 'Bone Jumble')
    speak(g)
    answer(g, "Bone Jumble (opponent's cemetery)")
    expect(g.prompts[0]?.kind).toBe('chooseSquare')
    g.players[1].cemetery = g.players[1].cemetery.filter((id) => id !== theirs) // it left meanwhile
    answer(g, { x: 2, y: 2 })
    expect(g.players[0].cemetery, 'your copy is not taken instead').toContain(mine)
    expect(Object.values(g.units).some((u) => u.name === 'Bone Jumble')).toBe(false)
    expect(avatarOf(g, 0).usedThisTurn.speak).toBeFalsy()
  })
})
