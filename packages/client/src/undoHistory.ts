// The take-back history of a game played on this device (pass-and-play, or against the computer), kept in
// step with the game's replay recording.
//
// Each move of yours stores the position before it and how long the recording was at that moment. Taking
// the move back restores that position AND cuts the recording back to that length, so the computer's
// replies to the move (a block, a choice it made) leave the recording along with the move itself. The
// recording used to lose one entry per take-back instead, which, when the computer had answered, dropped
// its answer and kept the move you took back. Replays of those games went wrong from that point.

export interface UndoHistory {
  /** positions before each of your moves (JSON), oldest first */
  snaps: string[]
  /** the recording's length when the matching position was stored */
  recLens: number[]
}

/** how many moves back a take-back can reach */
export const UNDO_DEPTH = 80

export const emptyUndoHistory = (): UndoHistory => ({ snaps: [], recLens: [] })

/** remember the position before a move, and how many actions the recording held before it */
export function pushUndo(h: UndoHistory, snapshot: string, recLen: number): void {
  h.snaps.push(snapshot)
  h.recLens.push(recLen)
  if (h.snaps.length > UNDO_DEPTH) { h.snaps.shift(); h.recLens.shift() }
}

/** Take the last move back: returns the position to restore (null when there is none) and cuts
 *  `actions` (the recording, if this game is recorded) back to where it was then. */
export function popUndo(h: UndoHistory, actions?: unknown[]): string | null {
  const snap = h.snaps.pop()
  const recLen = h.recLens.pop()
  if (snap === undefined) return null
  if (actions) {
    if (recLen !== undefined && recLen <= actions.length) actions.length = recLen
    else actions.pop()
  }
  return snap
}
