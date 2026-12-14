// The d20 of the roll for the first turn (src/dice.ts): the shape, the numbering, and that a throw always
// ends with the die lying flat inside the tray, however it was flicked.
import { describe, it, expect } from 'vitest'
import { FACES, NORMALS, PRINTED, INRADIUS, dot, rot, simulate, topFace, type Body, type Table } from '../src/dice'

/** a small repeatable random stream, so a failure names a throw that can be run again */
function stream(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
}

describe('the d20', () => {
  it('has 20 faces numbered 1 to 20, opposite faces adding up to 21', () => {
    expect(FACES).toHaveLength(20)
    expect([...PRINTED].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    for (let f = 0; f < 20; f++) {
      const opposite = NORMALS.findIndex((n) => dot(n, NORMALS[f]) < -0.999)
      expect(PRINTED[f] + PRINTED[opposite]).toBe(21)
    }
  })

  it('every throw comes to rest flat on a face, inside the tray, within the time allowed', () => {
    const rnd = stream(20)
    const tops = new Set<number>()
    for (let n = 0; n < 150; n++) {
      // a desktop tray and a phone-on-its-side tray, a second die sometimes lying in the way
      const phone = n % 3 === 0
      const t: Table = phone
        ? { w: 844, h: 390, r: 39, x0: 16, y0: 40, x1: 828, y1: 290, blocks: [] }
        : { w: 1280, h: 800, r: 72, x0: 29, y0: 72, x1: 1251, y1: 650, blocks: [] }
      if (n % 2) t.blocks = [[t.w / 2, (t.y0 + t.y1) / 2, INRADIUS * t.r]]
      const angle = rnd() * Math.PI * 2
      const speed = n % 5 === 0 ? 0 : 400 + rnd() * 2600 // every fifth is simply let go
      const q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]
      const l = Math.hypot(...q)
      const start: Body = {
        p: [t.x0 + t.r + rnd() * (t.x1 - t.x0 - 2 * t.r), t.y0 + t.r + rnd() * (t.y1 - t.y0 - 2 * t.r), t.r * 2.4],
        v: [Math.cos(angle) * speed, Math.sin(angle) * speed, 260],
        q: [q[0] / l, q[1] / l, q[2] / l, q[3] / l],
        w: [(rnd() - 0.5) * 60, (rnd() - 0.5) * 60, (rnd() - 0.5) * 16],
      }
      const frames = simulate(start, t)
      const last = frames[frames.length - 1]
      const top = topFace(last.q)
      tops.add(top)
      expect(frames.length, `throw ${n} still rolling`).toBeLessThan(60 * 12)
      expect(rot(last.q, NORMALS[top])[2], `throw ${n} not flat`).toBeGreaterThan(0.999)
      expect(last.p[2], `throw ${n} off the table`).toBeCloseTo(INRADIUS * t.r, 3)
      expect(last.p[0]).toBeGreaterThan(t.x0)
      expect(last.p[0]).toBeLessThan(t.x1)
      expect(last.p[1]).toBeGreaterThan(t.y0)
      expect(last.p[1]).toBeLessThan(t.y1)
    }
    expect(tops.size).toBeGreaterThan(12) // the throw matters: it does not keep landing the same way up
  })
})
