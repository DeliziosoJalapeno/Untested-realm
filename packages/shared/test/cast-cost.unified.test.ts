// Every cast pays the same cost pipeline (effectiveCost + Blood Mana + one-shot discounts):
//  - Deathspeaker's echo ("cast a copy of it") used the PRINTED cost — now it gets every cost modifier
//    (Philosopher's Stone, a one-shot discount…) and is heard as a cast (onSpellCast).
//  - Archimago's echo (a real cast through castSpell) gets them too.
//  - Philosopher's Stone counts only the BEARER's own casts, and per turn (not the opponent's casts, not
//    the bearer's controller's other spellcasters).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, act, answer, placeSite, waiveThreshold, giveArtifact, castMagic } from './helpers'
import { avatarOf, getCard, getScript, makeCtx, effectiveCost, type GameState, type PlayerId } from '../src'
import '../src/cards/scripts/index'

function bury(g: GameState, owner: PlayerId, name: string): string {
  const cid = `c${g.nextId++}`; g.cards[cid] = { id: cid, name, owner } as any
  g.players[owner].cemetery.push(cid)
  return cid
}

function deathspeakerBoard(): GameState {
  const g: GameState = newGame(); keepBoth(g); g.turn = 3
  const av = avatarOf(g, 0); av.name = 'Deathspeaker'; av.x = 0; av.y = 0
  waiveThreshold(g, 0)
  g.players[0].mana = 20
  placeSite(g, 0, 'Spire', 2, 2)
  return g
}
function speak(g: GameState, name: string): void {
  getScript('Deathspeaker')!.abilities![0].effect(makeCtx(g, avatarOf(g, 0).id, 0, []))
  answer(g, name)
  if (g.prompts[0]?.kind === 'chooseSquare') answer(g, { x: 2, y: 2 })
}

describe('Deathspeaker echo pays the unified cast cost', () => {
  it('a Philosopher\'s Stone on the Deathspeaker discounts the echo by (1), once per element', () => {
    const g = deathspeakerBoard()
    giveArtifact(g, avatarOf(g, 0), "Philosopher's Stone")
    bury(g, 0, 'Stygian Archers'); bury(g, 0, 'Stygian Archers')
    speak(g, 'Stygian Archers')
    expect(g.players[0].mana, 'first air spell this turn: 3 − 1').toBe(20 - 2)
    // the echo was a cast of an air spell, so a second air spell gets no discount
    expect(effectiveCost(g, 0, 'Stygian Archers', avatarOf(g, 0))).toBe(getCard('Stygian Archers').cost)
  })

  it('a one-shot spell discount is applied and spent by the echo', () => {
    const g = deathspeakerBoard()
    g.flow = g.flow ?? {}
    g.flow.spellDiscounts = [{ player: 0, amount: 2, turn: g.turn }]
    bury(g, 0, 'Stygian Archers')
    speak(g, 'Stygian Archers')
    expect(g.players[0].mana).toBe(20 - 1)
    expect(g.flow.spellDiscounts ?? []).toHaveLength(0)
  })

  it('the echo is heard as a cast (onSpellCast)', () => {
    const g = deathspeakerBoard()
    const heard: string[] = []
    const script = getScript("Philosopher's Stone")!
    const orig = script.onSpellCast
    giveArtifact(g, avatarOf(g, 0), "Philosopher's Stone")
    script.onSpellCast = (ctx, by, name, casterId, t) => { heard.push(name); orig?.(ctx, by, name, casterId, t) }
    try {
      bury(g, 0, 'Bone Jumble')
      speak(g, 'Bone Jumble')
    } finally { script.onSpellCast = orig }
    expect(heard).toEqual(['Bone Jumble'])
  })

  it("on Death's Door the echo still costs (0)", () => {
    const g = deathspeakerBoard()
    avatarOf(g, 0).deathsDoor = true
    bury(g, 0, 'Stygian Archers')
    speak(g, 'Stygian Archers')
    expect(g.players[0].mana).toBe(20)
  })

  it('not enough mana even after modifiers: nothing happens', () => {
    const g = deathspeakerBoard()
    g.players[0].mana = 2
    const cid = bury(g, 0, 'Stygian Archers')
    getScript('Deathspeaker')!.abilities![0].effect(makeCtx(g, avatarOf(g, 0).id, 0, []))
    answer(g, 'Stygian Archers')
    expect(g.prompts.length).toBe(0)
    expect(g.players[0].cemetery).toContain(cid)
    expect(g.players[0].mana).toBe(2)
  })
})

describe('Archimago echo pays the unified cast cost', () => {
  it('a Philosopher\'s Stone on Archimago discounts the echoed magic', () => {
    const g = newGame(); keepBoth(g)
    const av = avatarOf(g, 0); av.name = 'Archimago'; av.life = 10
    giveArtifact(g, av, "Philosopher's Stone")
    for (let i = 0; i < 3; i++) bury(g, 0, 'Divine Healing')
    g.players[0].mana = 5; waiveThreshold(g, 0)
    act(g, 0, { t: 'activate', sourceId: av.id, ability: 'echo' })
    answer(g, [0]); answer(g, [0, 1])
    expect(av.life, 'the copy resolved').toBe(17)
    expect(g.players[0].mana).toBe(5 - Math.max(0, (getCard('Divine Healing').cost ?? 0) - 1))
  })
})

describe("Philosopher's Stone counts only the bearer's casts, each turn", () => {
  it("the opponent's cast of an element does not use up the bearer's discount", () => {
    const g = newGame(); keepBoth(g)
    const av = avatarOf(g, 0)
    giveArtifact(g, av, "Philosopher's Stone")
    waiveThreshold(g, 1)
    g.activePlayer = 1
    castMagic(g, 1, 'Divine Healing')
    g.activePlayer = 0
    expect(effectiveCost(g, 0, 'Divine Healing', av)).toBe((getCard('Divine Healing').cost ?? 0) - 1)
  })

  it("a cast from a previous turn doesn't carry over (the tally is per turn)", () => {
    const g = newGame(); keepBoth(g)
    const av = avatarOf(g, 0)
    giveArtifact(g, av, "Philosopher's Stone")
    waiveThreshold(g, 0)
    castMagic(g, 0, 'Divine Healing')
    expect(effectiveCost(g, 0, 'Divine Healing', av), 'used this turn').toBe(getCard('Divine Healing').cost)
    g.turn += 2
    expect(effectiveCost(g, 0, 'Divine Healing', av), 'a new turn').toBe((getCard('Divine Healing').cost ?? 0) - 1)
  })
})
