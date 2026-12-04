// Sissi Marksmen "may shoot across the top and bottom edges of the realm". The computer used to aim only
// along lines that stop at the board edge, so it never took her signature shot: from its own home row,
// straight across the edge into the enemy avatar on theirs.
import { describe, it, expect } from 'vitest'
import { board, usummon, avatarOf, applyAction, place, type GameState } from '@sorcery/shared'
import { botAction } from '../src/bot'

function setup(name: string): { g: GameState; shooter: string } {
  const g = board(); g.prompts = []
  const mine = avatarOf(g, 0), theirs = avatarOf(g, 1)
  // line the enemy avatar up in the shooter's column, on the far edge row from the shooter
  const yMine = theirs.y === 0 ? 3 : 0
  for (const y of [yMine, theirs.y]) if (!Object.values(g.sites).some((s) => s.x === theirs.x && s.y === y)) place(g, y === yMine ? 0 : 1, 'Spire', theirs.x, y)
  const shooter = usummon(g, 0, name, theirs.x, yMine)
  const u = g.units[shooter]; u.enteredTurn = -5; u.tapped = false
  // keep everything else quiet: nothing in between, our avatar out of the way
  void mine
  g.activePlayer = 0
  return { g, shooter }
}

describe('the computer takes Sissi Marksmen\'s shot across the edge', () => {
  it('shoots the enemy avatar across the top/bottom edge', () => {
    const { g, shooter } = setup('Sissi Marksmen')
    const theirs = avatarOf(g, 1)
    const lifeBefore = theirs.life
    const a: any = botAction(g, 0)
    expect(a, JSON.stringify(a)).toMatchObject({ t: 'activate', sourceId: shooter, ability: 'ranged' })
    expect(applyAction(g, 0, a).ok).toBe(true)
    expect(avatarOf(g, 1).life).toBeLessThan(lifeBefore!)
  })
})
