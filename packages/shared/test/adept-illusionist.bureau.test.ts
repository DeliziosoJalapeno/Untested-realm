// Adept Illusionist vs Bureau of Occult Control (FAQ, Bureau): searching the cemetery is access and costs
// (2); "Adept Illusionist may search your spellbook and hand for another copy of itself, but not your
// cemetery" without paying. Which zone the copy comes from is the player's choice.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, injectToHand, placeSite, act, answer } from './helpers'
import type { GameState } from '../src'
import '../src/cards/scripts/index'

const NAME = 'Adept Illusionist'
const count = (g: GameState) => Object.values(g.units).filter((u) => u.name === NAME).length

function setup(bureau: boolean, mana: number) {
  const g = newGame() as GameState; keepBoth(g)
  placeSite(g, 0, 'Rustic Village', 1, 1) // the only nearby site: no square prompt
  if (bureau) placeSite(g, 1, 'Bureau of Occult Control', 4, 3)
  const caster = summonCard(g, 0, NAME, 1, 1)
  g.players[0].mana = mana
  const toCemetery = () => {
    const id = `cdead${g.nextId++}`
    g.cards[id] = { id, name: NAME, owner: 0 }
    g.players[0].cemetery.push(id)
    return id
  }
  const mirror = () => act(g, 0, { t: 'activate', sourceId: caster.id, ability: 'mirror' })
  return { g, caster, toCemetery, mirror }
}

describe('Adept Illusionist and Bureau of Occult Control', () => {
  it('pays (2) to summon the copy from the cemetery', () => {
    const { g, toCemetery, mirror } = setup(true, 2)
    const dead = toCemetery()
    mirror()
    expect(count(g)).toBe(2)
    expect(g.players[0].cemetery).not.toContain(dead)
    expect(g.players[0].mana, 'the toll was paid').toBe(0)
  })

  it("can't reach the cemetery without (2): the copy stays dead", () => {
    const { g, toCemetery, mirror } = setup(true, 1)
    const dead = toCemetery()
    mirror()
    expect(count(g)).toBe(1)
    expect(g.players[0].cemetery).toContain(dead)
    expect(g.players[0].mana).toBe(1)
  })

  it('unable to pay, it still searches the hand (no zone question)', () => {
    const { g, toCemetery, mirror } = setup(true, 0)
    const dead = toCemetery()
    injectToHand(g, 0, NAME)
    mirror()
    expect(g.prompts.length).toBe(0)
    expect(count(g)).toBe(2)
    expect(g.players[0].cemetery, 'the cemetery copy was not taken').toContain(dead)
  })

  it('with the toll affordable, the player picks the zone; the cemetery costs (2)', () => {
    const { g, toCemetery, mirror } = setup(true, 3)
    const dead = toCemetery()
    injectToHand(g, 0, NAME)
    mirror()
    const opts = (g.prompts[0]?.data as any)?.options as string[]
    expect(opts).toEqual(['hand', 'cemetery (pay (2) — Bureau of Occult Control)'])
    answer(g, opts[1])
    expect(count(g)).toBe(2)
    expect(g.players[0].cemetery).not.toContain(dead)
    expect(g.players[0].hand.some((id) => g.cards[id].name === NAME), 'the hand copy stays').toBe(true)
    expect(g.players[0].mana).toBe(1)
  })

  it('choosing the hand pays nothing', () => {
    const { g, toCemetery, mirror } = setup(true, 3)
    toCemetery()
    injectToHand(g, 0, NAME)
    mirror()
    answer(g, 'hand')
    expect(count(g)).toBe(2)
    expect(g.players[0].mana).toBe(3)
  })

  it('without a Bureau, the cemetery is free and still a choice (not auto-picked from hand)', () => {
    const { g, toCemetery, mirror } = setup(false, 0)
    const dead = toCemetery()
    injectToHand(g, 0, NAME)
    mirror()
    answer(g, 'cemetery')
    expect(g.players[0].cemetery).not.toContain(dead)
    expect(g.players[0].hand.some((id) => g.cards[id].name === NAME)).toBe(true)
  })
})
