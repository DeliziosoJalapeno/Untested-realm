// "What did the computer just do?" — the computer's last turn, kept on the board.
//
// Each computer action is compared with the board before it, and what changed is kept as marks: units
// that moved (an arrow from where they were), new cards in the realm, damage taken and life lost, and
// units that died. The log lines those actions wrote are kept with them, so the turn can be listed by the
// board instead of dug out of the log. The trail starts over when the computer's next turn begins; anything
// it does during your turn (a block, a reply to a prompt) is added to the same trail.
//
// Everything compared here is in the realm or the log, which both players can see, so the marks show
// nothing the board itself doesn't.
import type { Action, GameState, PlayerId } from '@sorcery/shared'

export type Sq = { x: number; y: number }
export type TrailMark =
  /** a unit changed square (its own move, or pushed / pulled / teleported by the computer) */
  | { k: 'move'; id: string; name: string; from: Sq; to: Sq; theirs: boolean; attack: boolean }
  /** a card that arrived in the realm: a summoned minion or token, a played site */
  | { k: 'new'; id: string; name: string; at: Sq; what: 'unit' | 'site' }
  /** damage a unit took, or life an avatar lost (summed per unit when shown) */
  | { k: 'hit'; id: string; name: string; at: Sq; amount: number; theirs: boolean; avatar: boolean }
  /** a unit that left the realm (died, or was banished / returned) */
  | { k: 'gone'; id: string; name: string; at: Sq; theirs: boolean }

export interface BotTrail {
  /** the computer's turn this trail belongs to */
  turn: number
  marks: TrailMark[]
  lines: { turn: number; msg: string }[]
  /** bumps on every change, so React sees a new trail */
  rev: number
}

export const emptyTrail = (turn: number): BotTrail => ({ turn, marks: [], lines: [], rev: 0 })

/** What one computer action changed, from the board before it to the board after it. */
export function diffBotAction(before: GameState, after: GameState, action: Action, bot: PlayerId): { marks: TrailMark[]; lines: { turn: number; msg: string }[] } {
  const marks: TrailMark[] = []
  const attackerId = action.t === 'moveAttack' && action.attack ? action.unitId : null
  for (const [id, u] of Object.entries(before.units)) {
    const now = after.units[id]
    const at = { x: u.x, y: u.y }
    const theirs = u.controller === bot
    if (!now) {
      marks.push({ k: 'gone', id, name: u.name, at, theirs })
      continue
    }
    if (now.x !== u.x || now.y !== u.y) {
      marks.push({ k: 'move', id, name: u.name, from: at, to: { x: now.x, y: now.y }, theirs: now.controller === bot, attack: id === attackerId })
    }
    const lost = u.isAvatar ? (u.life ?? 0) - (now.life ?? 0) : now.damage - u.damage
    if (lost > 0) marks.push({ k: 'hit', id, name: now.name, at: { x: now.x, y: now.y }, amount: lost, theirs: now.controller === bot, avatar: u.isAvatar })
  }
  for (const [id, u] of Object.entries(after.units)) {
    if (before.units[id] || u.isAvatar) continue
    if (u.controller === bot) marks.push({ k: 'new', id, name: u.name, at: { x: u.x, y: u.y }, what: 'unit' })
  }
  for (const [id, s] of Object.entries(after.sites)) {
    if (before.sites[id] || s.isRubble || s.owner !== bot) continue
    marks.push({ k: 'new', id, name: s.name, at: { x: s.x, y: s.y }, what: 'site' })
  }
  // the log only grows during a game; take what this action wrote (skip turn banners, which the panel shows itself)
  const lines = after.log.length >= before.log.length
    ? after.log.slice(before.log.length).filter((l) => !/^—.*—$/.test(l.msg.trim())).map((l) => ({ turn: l.turn, msg: l.msg }))
    : []
  return { marks, lines }
}

/** Fold one action's changes into the trail. A new computer turn starts a fresh trail. */
export function extendTrail(trail: BotTrail | null, before: GameState, after: GameState, action: Action, bot: PlayerId): BotTrail {
  if (before.phase === 'mulligan') return trail ?? emptyTrail(after.turn) // the opening hands aren't a turn
  const botTurn = after.activePlayer === bot ? after.turn : before.activePlayer === bot ? before.turn : null
  let t = trail
  if (!t || (botTurn !== null && botTurn !== t.turn)) t = emptyTrail(botTurn ?? after.turn)
  const { marks, lines } = diffBotAction(before, after, action, bot)
  if (!marks.length && !lines.length) return t
  return { turn: t.turn, marks: [...t.marks, ...marks], lines: [...t.lines, ...lines].slice(-40), rev: t.rev + 1 }
}

/** The marks as they are drawn: chained moves of one unit joined into one arrow (first square → last),
 *  damage summed per unit, and a unit that left the realm shown only as gone (not also moved or hit). */
export function drawableMarks(trail: BotTrail): TrailMark[] {
  const gone = new Set(trail.marks.filter((m) => m.k === 'gone').map((m) => m.id))
  const out: TrailMark[] = []
  const moveIdx = new Map<string, number>()
  const hitIdx = new Map<string, number>()
  for (const m of trail.marks) {
    if (m.k === 'move') {
      if (gone.has(m.id)) continue
      const i = moveIdx.get(m.id)
      if (i === undefined) { moveIdx.set(m.id, out.length); out.push({ ...m }) }
      else { const prev = out[i] as Extract<TrailMark, { k: 'move' }>; out[i] = { ...prev, to: m.to, attack: prev.attack || m.attack } }
    } else if (m.k === 'hit') {
      if (gone.has(m.id) && !m.avatar) continue
      const i = hitIdx.get(m.id)
      if (i === undefined) { hitIdx.set(m.id, out.length); out.push({ ...m }) }
      else { const prev = out[i] as Extract<TrailMark, { k: 'hit' }>; out[i] = { ...prev, amount: prev.amount + m.amount, at: m.at } }
    } else if (m.k === 'new') {
      if (gone.has(m.id)) continue
      out.push(m)
    } else {
      out.push(m)
    }
  }
  // a new card or a wound is shown where that unit ended up
  const lastPos = new Map<string, Sq>()
  for (const m of trail.marks) if (m.k === 'move') lastPos.set(m.id, m.to)
  const placed = out.map((m) => ((m.k === 'new' || m.k === 'hit') && lastPos.has(m.id) ? { ...m, at: lastPos.get(m.id)! } : m))
  // an arrow that ends where it started (out and back) says nothing
  return placed.filter((m) => m.k !== 'move' || m.from.x !== m.to.x || m.from.y !== m.to.y)
}
