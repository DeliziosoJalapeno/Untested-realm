import { describe, expect, it } from 'vitest'
import { mergeLogs, sanitizeGame, sanitizeLog } from '../src/testingLog'

const g = (id: string, updatedAt: number, extra: Record<string, unknown> = {}) => ({
  id, at: 1764500000000, updatedAt, myDeck: 'Fire Necromancer', myArchetype: 'Fire Necromancer', oppArchetype: 'Earth/Fire Archimago', result: 'W', venue: 'paper', ...extra,
})

describe('testing log', () => {
  it('keeps well-formed games and drops junk', () => {
    expect(sanitizeGame(g('game-001', 2))).toMatchObject({ id: 'game-001', result: 'W', venue: 'paper' })
    expect(sanitizeGame({ ...g('game-002', 2), result: 'X' })).toBeNull()
    expect(sanitizeGame({ ...g('bad id!', 2) })).toBeNull()
    expect(sanitizeGame({ ...g('game-003', 2), venue: 'moon', notes: 'x'.repeat(900) })).toMatchObject({ venue: 'other' })
    expect(sanitizeGame({ ...g('game-003', 2), notes: 'x'.repeat(900) })!.notes!.length).toBe(500)
    expect(sanitizeLog({ games: [g('game-001', 1), 'nope', null] }).games).toHaveLength(1)
  })

  it('merges two devices: union, newest edit wins, deletions stick', () => {
    const phone = sanitizeLog({ games: [g('game-aaa', 1), g('game-bbb', 5, { result: 'L' }), g('game-ccc', 9, { deleted: true })] })
    const laptop = sanitizeLog({ games: [g('game-bbb', 3), g('game-ccc', 4), g('game-ddd', 2)] })
    const m = mergeLogs(laptop, phone)
    expect(m.games.map((x) => x.id).sort()).toEqual(['game-aaa', 'game-bbb', 'game-ccc', 'game-ddd'])
    expect(m.games.find((x) => x.id === 'game-bbb')!.result).toBe('L')
    expect(m.games.find((x) => x.id === 'game-ccc')!.deleted).toBe(true)
  })

  it('keeps a void reason through sanitize and merge, and a restore clears it', () => {
    expect(sanitizeGame({ ...g('game-v01', 2), void: 'Engine bug' })!.void).toBe('Engine bug')
    const voided = sanitizeLog({ games: [{ ...g('game-v01', 5), void: 'Engine bug' }] })
    const old = sanitizeLog({ games: [g('game-v01', 2)] })
    expect(mergeLogs(old, voided).games[0].void).toBe('Engine bug')
    const restored = sanitizeLog({ games: [g('game-v01', 9)] })
    expect(mergeLogs(voided, restored).games[0].void).toBeUndefined()
  })

  it('an edited game keeps its edit mark, and the newer edit wins the merge', () => {
    const original = sanitizeLog({ games: [g('game-e01', 2)] })
    const edited = sanitizeLog({ games: [{ ...g('game-e01', 7), result: 'L', notes: 'misremembered', edited: true }] })
    const m = mergeLogs(original, edited)
    expect(m.games[0]).toMatchObject({ result: 'L', notes: 'misremembered', edited: true })
    expect(mergeLogs(edited, original).games[0].edited).toBe(true)
  })

  it('keeps the newest focus-deck plan', () => {
    const a = sanitizeLog({ games: [], focus: [{ deck: 'Bone Tide', archetype: 'Air/Water Necromancer', role: 'primary' }], focusUpdatedAt: 10 })
    const b = sanitizeLog({ games: [], focus: [{ deck: 'Fire Necromancer', archetype: 'Fire Necromancer', role: 'primary' }], focusUpdatedAt: 20 })
    expect(mergeLogs(a, b).focus![0].deck).toBe('Fire Necromancer')
    expect(mergeLogs(b, a).focus![0].deck).toBe('Fire Necromancer')
  })
})
