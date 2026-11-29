// Taking a move back in a game on this device keeps the replay recording in step (packages/client/src/undoHistory.ts).
// Before, one recorded action was dropped per take-back: when the computer had already answered the move
// (chosen its blockers, say), its answer was dropped and the taken-back move stayed in the recording, and
// the replay of the game went wrong from there (three of the games archived 27–29 Nov 2026).
import { describe, expect, it } from 'vitest'
import { emptyUndoHistory, popUndo, pushUndo, UNDO_DEPTH } from '../../client/src/undoHistory'

describe('take-backs and the replay recording', () => {
  it("drops the taken-back move and the computer's reply to it", () => {
    const h = emptyUndoHistory()
    const rec: string[] = ['bot: end turn']
    pushUndo(h, 'before attack', rec.length); rec.push('you: attack')
    rec.push('computer: no block') // the computer answers; it has no take-back entry of its own
    expect(popUndo(h, rec)).toBe('before attack')
    expect(rec).toEqual(['bot: end turn'])
  })

  it('takes back several moves in a row', () => {
    const h = emptyUndoHistory()
    const rec: string[] = []
    pushUndo(h, 'p0', rec.length); rec.push('site')
    pushUndo(h, 'p1', rec.length); rec.push('cast')
    expect(popUndo(h, rec)).toBe('p1')
    expect(popUndo(h, rec)).toBe('p0')
    expect(rec).toEqual([])
    expect(popUndo(h, rec)).toBeNull()
  })

  it(`keeps the last ${UNDO_DEPTH} moves, the lengths with them`, () => {
    const h = emptyUndoHistory()
    const rec: number[] = []
    for (let i = 0; i < UNDO_DEPTH + 5; i++) { pushUndo(h, `p${i}`, rec.length); rec.push(i) }
    expect(h.snaps).toHaveLength(UNDO_DEPTH)
    expect(popUndo(h, rec)).toBe(`p${UNDO_DEPTH + 4}`)
    expect(rec).toHaveLength(UNDO_DEPTH + 4)
  })
})
