// Highgate Guide: "Nearby allies are Protected from sites" (the Guide is its own nearby ally). Protected from X
// means X can't move, modify or impede it, targeted or not (codex), so Innsmouth Dock's untargeted "lure an
// adjacent minion" can't choose the Guide or an ally beside it -- yours or the opponent's. It used to, since
// only TARGETED picks checked protection.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite, summonCard, act, actFail } from './helpers'
import { type GameState } from '../src'
import '../src/cards/scripts/index'

function board() {
  const g = newGame() as GameState; keepBoth(g)
  for (const s of Object.values(g.sites)) delete g.sites[s.id]
  const dock = placeSite(g, 0, 'Innsmouth Dock', 1, 1)
  for (const [x, y] of [[1, 2], [2, 1], [0, 1], [2, 2]]) placeSite(g, 0, 'Rustic Village', x, y)
  return { g, dock }
}
const lure = (g: GameState, dockId: string, unitId: string) => ({ t: 'activate', sourceId: dockId, ability: 'lure', targets: [unitId] }) as any

describe('Innsmouth Dock cannot lure what a Highgate Guide protects', () => {
  for (const owner of [0, 1] as const) {
    it(`not the Guide itself (${owner === 0 ? 'yours' : "the opponent's"})`, () => {
      const { g, dock } = board()
      const guide = summonCard(g, owner, 'Highgate Guide', 1, 2); guide.enteredTurn = -1
      expect(actFail(g, 0, lure(g, dock.id, guide.id))).toMatch(/protected/)
      expect({ x: guide.x, y: guide.y }).toEqual({ x: 1, y: 2 })
    })

    it(`not an ally nearby the Guide (${owner === 0 ? 'yours' : "the opponent's"})`, () => {
      const { g, dock } = board()
      summonCard(g, owner, 'Highgate Guide', 2, 2).enteredTurn = -1
      const ally = summonCard(g, owner, 'Bone Jumble', 2, 1); ally.enteredTurn = -1
      expect(actFail(g, 0, lure(g, dock.id, ally.id))).toMatch(/protected/)
      expect({ x: ally.x, y: ally.y }).toEqual({ x: 2, y: 1 })
    })
  }

  it('an unprotected adjacent minion is still lured', () => {
    const { g, dock } = board()
    const foe = summonCard(g, 1, 'Bone Jumble', 0, 1); foe.enteredTurn = -1
    act(g, 0, lure(g, dock.id, foe.id))
    expect({ x: foe.x, y: foe.y }).toEqual({ x: 1, y: 1 })
  })
})
