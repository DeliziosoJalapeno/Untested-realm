// Bot eval: a warded site is worth a little to its controller (more on a border site, next to an enemy
// site) and counts against the foe; each copy left in my collection is worth a little too.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, placeSite } from './helpers'
import { explainEval, getCard, DEFAULT_WEIGHTS as W, type GameState, type PlayerId } from '../src'

const term = (g: GameState, me: PlayerId, k: string) => (explainEval(g, me).terms as Record<string, number>)[k] ?? 0

describe('site ward value', () => {
  it('own ward +, foe ward −; a border site is worth more', () => {
    const g = newGame() as GameState; keepBoth(g); g.sites = {}
    placeSite(g, 0, 'Valley', 0, 0).ward = true                 // mine, far from the foe
    placeSite(g, 0, 'Valley', 2, 1).ward = true                 // mine, borders the foe site at (2,2)
    placeSite(g, 1, 'Valley', 2, 2)
    expect(term(g, 0, 'siteWard')).toBe(2 * W.siteWard + W.siteWardBorder)
    expect(term(g, 1, 'siteWard')).toBe(-(2 * W.siteWard + W.siteWardBorder))
    expect(W.siteWard + W.siteWardBorder).toBeLessThanOrEqual(W.kwWard) // kept modest
  })

  it('no wards, no term; rubble does not count', () => {
    const g = newGame() as GameState; keepBoth(g); g.sites = {}
    const s = placeSite(g, 0, 'Valley', 0, 0)
    expect(term(g, 0, 'siteWard')).toBe(0)
    s.ward = true; s.isRubble = true; s.controller = null
    expect(term(g, 0, 'siteWard')).toBe(0)
  })
})

describe('hand value', () => {
  it('each spell: flat myHand + myHandPerPoint per cost and threshold point; sites count 0', () => {
    const g = newGame() as GameState; keepBoth(g)
    const add = (name: string) => { const id = `chand${g.nextId++}`; g.cards[id] = { id, name, owner: 0 }; return id }
    g.players[0].hand = [add('Lightning Bolt'), add('Valley')]
    const bolt = getCard('Lightning Bolt')
    const pips = Object.values(bolt.thresholds).reduce((a: number, b) => a + (b ?? 0), 0)
    expect(term(g, 0, 'myHand')).toBe(W.myHand + W.myHandPerPoint * ((bolt.cost ?? 0) + pips))
  })

  it('an X-cost spell is worth the flat myHandXCost', () => {
    const g = newGame() as GameState; keepBoth(g)
    const id = `chand${g.nextId++}`; g.cards[id] = { id, name: 'Arcane Barrage', owner: 0 }
    g.players[0].hand = [id]
    expect(getCard('Arcane Barrage').cost ?? null).toBeNull()
    expect(term(g, 0, 'myHand')).toBe(W.myHandXCost)
  })
})

describe('collection value', () => {
  it('a small worth per copy in my collection; the foe\'s is ignored', () => {
    const g = newGame() as GameState; keepBoth(g)
    g.players[0].collection = { 'Bone Jumble': 2, 'Lightning Bolt': 1 }
    g.players[1].collection = { 'Bone Jumble': 5 }
    expect(term(g, 0, 'myCollection')).toBe(3 * W.myCollection)
    expect(term(g, 1, 'myCollection')).toBe(5 * W.myCollection)
    g.players[0].collection['Lightning Bolt'] = 0
    expect(term(g, 0, 'myCollection')).toBe(2 * W.myCollection)
    expect(W.myCollection).toBeLessThan(W.myHand)
  })
})
