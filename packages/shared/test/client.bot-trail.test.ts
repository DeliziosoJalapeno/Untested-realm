// The computer's last turn, kept on the board (packages/client/src/botTrail.ts): what each of its actions
// changed — moves, new cards, damage, deaths — and the log lines, folded into one trail per turn.
import { describe, expect, it } from 'vitest'
import { diffBotAction, drawableMarks, extendTrail } from '../../client/src/botTrail'

const unit = (id: string, name: string, controller: 0 | 1, x: number, y: number, extra: Record<string, unknown> = {}) =>
  ({ id, cardId: `c${id}`, name, owner: controller, controller, isAvatar: false, x, y, region: 'surface', tapped: false, damage: 0, enteredTurn: 1, modifiers: [], carrying: [], carryingUnits: [], ...extra })
const state = (over: Record<string, unknown>) =>
  ({ turn: 4, activePlayer: 1, phase: 'main', units: {}, sites: {}, log: [], ...over }) as any

describe('bot trail', () => {
  it('sees a move to attack, the damage, a summon and a death', () => {
    const before = state({
      units: {
        a: unit('a', 'Phase Assassin', 1, 2, 2),
        me: unit('me', 'Necromancer', 0, 2, 0, { isAvatar: true, life: 20 }),
        sk: unit('sk', 'Skeleton', 0, 1, 0),
      },
      log: [{ turn: 4, player: null, msg: '— Turn 4: Computer —' }],
    })
    const after = state({
      units: {
        a: unit('a', 'Phase Assassin', 1, 2, 0, { damage: 1 }),
        me: unit('me', 'Necromancer', 0, 2, 0, { isAvatar: true, life: 17 }),
        imp: unit('imp', 'Wild Imp', 1, 3, 3),
      },
      log: [
        { turn: 4, player: null, msg: '— Turn 4: Computer —' },
        { turn: 4, player: 1, msg: 'Phase Assassin attacks Necromancer!' },
        { turn: 4, player: null, msg: 'Necromancer takes 3 damage (life 17).' },
      ],
    })
    const { marks, lines } = diffBotAction(before, after, { t: 'moveAttack', unitId: 'a', path: [], attack: { kind: 'unit', id: 'me' } } as any, 1)
    expect(marks).toContainEqual(expect.objectContaining({ k: 'move', id: 'a', from: { x: 2, y: 2 }, to: { x: 2, y: 0 }, attack: true, theirs: true }))
    expect(marks).toContainEqual(expect.objectContaining({ k: 'hit', id: 'me', amount: 3, avatar: true, theirs: false }))
    expect(marks).toContainEqual(expect.objectContaining({ k: 'hit', id: 'a', amount: 1, theirs: true }))
    expect(marks).toContainEqual(expect.objectContaining({ k: 'gone', id: 'sk', name: 'Skeleton', theirs: false }))
    expect(marks).toContainEqual(expect.objectContaining({ k: 'new', id: 'imp', what: 'unit' }))
    expect(lines.map((l) => l.msg)).toEqual(['Phase Assassin attacks Necromancer!', 'Necromancer takes 3 damage (life 17).'])
  })

  it('starts over on the computer’s next turn, keeps its replies during yours, and ignores the opening hands', () => {
    const s0 = state({ phase: 'mulligan', turn: 0, units: {}, log: [] })
    const s0b = state({ phase: 'mulligan', turn: 0, units: {}, log: [{ turn: 0, player: 1, msg: 'Computer mulligans 1 card(s).' }] })
    let t = extendTrail(null, s0, s0b, { t: 'keepHand' } as any, 1)
    expect(t.lines).toEqual([])

    const a = state({ turn: 2, units: { w: unit('w', 'Wild Imp', 1, 0, 3) } })
    const b = state({ turn: 2, units: { w: unit('w', 'Wild Imp', 1, 0, 2) } })
    t = extendTrail(t, a, b, { t: 'moveAttack', unitId: 'w', path: [] } as any, 1)
    expect(t.turn).toBe(2)
    // during the player's turn 3 the computer blocks: same trail
    const c = state({ turn: 3, activePlayer: 0, units: { w: unit('w', 'Wild Imp', 1, 0, 1) } })
    t = extendTrail(t, b, c, { t: 'prompt', promptId: 'p', choice: 'w' } as any, 1)
    expect(t.turn).toBe(2)
    expect(drawableMarks(t)).toEqual([expect.objectContaining({ k: 'move', id: 'w', from: { x: 0, y: 3 }, to: { x: 0, y: 1 } })])
    // its next turn starts a fresh trail
    const d = state({ turn: 4, units: { w: unit('w', 'Wild Imp', 1, 1, 1) } })
    t = extendTrail(t, c, d, { t: 'moveAttack', unitId: 'w', path: [] } as any, 1)
    expect(t.turn).toBe(4)
    expect(drawableMarks(t)).toEqual([expect.objectContaining({ k: 'move', from: { x: 0, y: 1 }, to: { x: 1, y: 1 } })])
  })

  it('sums the damage on one unit and shows a unit that died only as gone', () => {
    const a = state({ units: { x: unit('x', 'Bog Troll', 0, 1, 1), y: unit('y', 'Ogre', 0, 2, 1) } })
    const b = state({ units: { x: unit('x', 'Bog Troll', 0, 1, 1, { damage: 2 }), y: unit('y', 'Ogre', 0, 2, 1, { damage: 3 }) } })
    const c = state({ units: { x: unit('x', 'Bog Troll', 0, 1, 1, { damage: 3 }) } })
    let t = extendTrail(null, a, b, { t: 'castSpell' } as any, 1)
    t = extendTrail(t, b, c, { t: 'castSpell' } as any, 1)
    const m = drawableMarks(t)
    expect(m).toContainEqual(expect.objectContaining({ k: 'hit', id: 'x', amount: 3 }))
    expect(m).toContainEqual(expect.objectContaining({ k: 'gone', id: 'y', name: 'Ogre' }))
    expect(m.some((k) => k.k === 'hit' && k.id === 'y')).toBe(false)
  })
})
