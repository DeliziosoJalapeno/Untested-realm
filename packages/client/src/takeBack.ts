// Taking a move back in a game on this device (against the computer, or pass-and-play), by request.
// Undo used to happen the instant you pressed it. Now you're asked first, shown exactly what will be
// undone (your move and anything the computer did in reply), and the computer refuses a take-back
// that would hide what it revealed: a card drawn or looked at, a search, a shuffle, a random outcome.
// Undoing those would let you peek and try again. In pass-and-play both players are at the screen,
// so the dialog asks both of them to agree, and nothing is refused.
import type { GameState } from '@sorcery/shared'

/** log lines that mean hidden information came out (or chance decided something) */
const HIDDEN = /\bdraws?\b|\breveal|\blooks? at\b|\bsearch|\bshuffles?\b|\bat random\b|\brandomly\b|\bpeeks?\b|\bmulligan/i

export interface TakeBack {
  /** what will be undone, oldest first (the game log's own lines) */
  lines: string[]
  /** why the computer won't allow it, or null */
  blocked: string | null
  mode: 'bot' | 'hotseat'
}

/** Describe taking back to `snapshot` (the position stored before your last move) from `current`. */
export function describeTakeBack(snapshot: string, current: GameState, mode: 'bot' | 'hotseat'): TakeBack {
  let before = 0
  try { before = (JSON.parse(snapshot) as GameState).log.length } catch { before = current.log.length }
  const lines = current.log.slice(before).map((e) => e.msg)
  const revealing = mode === 'bot' ? lines.find((l) => HIDDEN.test(l)) : undefined
  return {
    lines,
    blocked: revealing
      ? `That move revealed something you couldn't see before ("${revealing}"). Against the computer, a move that showed hidden information or left something to chance can't be taken back.`
      : null,
    mode,
  }
}
