// The Geistwood: "Genesis abilities here are also Deathrite abilities." A minion dying here runs its
// Genesis again as it dies — and a Genesis that TARGETS (Vile Imp: "May deal 2 damage to target adjacent
// unit") must let its controller pick that target from the death location, not fire blind with none.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite, answer, act, castMagic, giveMana, waiveThreshold, settlePrompts, injectToHand } from './helpers'
import { getScript, killUnit, avatarOf, runDamageEvent, dealDamageToUnit, checkStateBased, type GameState } from '../src'
import '../src/cards/scripts/index'

function setup(owner: 0 | 1 = 0) {
  const g = newGame() as GameState; keepBoth(g)
  const other = (1 - owner) as 0 | 1
  placeSite(g, owner, 'The Geistwood', 2, 2)
  placeSite(g, other, 'Rustic Village', 2, 3)
  const imp = summonCard(g, owner, 'Vile Imp', 2, 2); imp.enteredTurn = -1
  const foe = summonCard(g, other, 'Bone Jumble', 2, 3); foe.enteredTurn = -1 // 1/1, adjacent to the imp
  return { g, imp, foe }
}

describe('The Geistwood — a dying Vile Imp fires its targeted Genesis as a Deathrite', () => {
  it('killed by an effect: prompts its controller for the adjacent target, then deals 2', () => {
    const { g, imp, foe } = setup()
    killUnit(g, imp.id)
    const p = g.prompts[0]
    expect(p?.kind, 'the echo asks for the Genesis target').toBe('chooseTargets')
    expect(p.player).toBe(0)
    expect(p.data.candidates).toContain(foe.id)
    expect(p.data.candidates, 'the dying imp is not offered as its own target').not.toContain(imp.id)
    expect(g.units[imp.id], 'the imp lingers while its rite resolves').toBeDefined()
    answer(g, [foe.id])
    expect(g.units[foe.id], 'the echoed Genesis dealt 2 to the adjacent foe').toBeUndefined()
    expect(g.units[imp.id], 'the imp has died once its rite resolved').toBeUndefined()
  })

  it('the target may be skipped (upTo) — the imp still dies, nothing is hit', () => {
    const { g, imp, foe } = setup()
    killUnit(g, imp.id)
    answer(g, [])
    expect(g.units[foe.id]).toBeDefined()
    expect(g.units[imp.id]).toBeUndefined()
  })

  it('killed by a Magic (Lightning Bolt) — the echo still prompts and resolves', () => {
    // the imp is player 1's; player 0 (the active player) bolts it
    const { g, imp, foe } = setup(1)
    giveMana(g, 0, 20); waiveThreshold(g, 0)
    const av = avatarOf(g, 0); av.x = 2; av.y = 3
    castMagic(g, 0, 'Lightning Bolt', { targets: ['sq:2,2'] })
    const p = g.prompts.find((q) => q.kind === 'chooseTargets' && q.player === 1)
    expect(p, 'the Geistwood echo prompts the imp\'s controller').toBeDefined()
    expect(p!.data.candidates).toContain(foe.id)
    act(g, 1, { t: 'prompt', promptId: p!.id, choice: [foe.id] })
    settlePrompts(g)
    expect(g.units[foe.id]).toBeUndefined()
    expect(g.units[imp.id]).toBeUndefined()
  })

  it('killed in combat (simultaneous strikes) — the echo still prompts and resolves', () => {
    // the imp is player 1's; player 0's attacker kills it in a fight
    const { g, imp, foe } = setup(1)
    const brute = summonCard(g, 0, 'Stygian Archers', 2, 2); brute.enteredTurn = -1
    act(g, 0, { t: 'moveAttack', unitId: brute.id, path: [], attack: { unit: imp.id } })
    for (let n = 0; n < 10 && g.prompts.length; n++) {
      const q = g.prompts[0]
      if (q.kind === 'chooseTargets' && q.player === 1 && q.data.candidates.includes(foe.id)) { answer(g, [foe.id]); continue }
      answer(g, q.kind === 'defend' ? [] : null)
    }
    expect(g.units[imp.id]).toBeUndefined()
    expect(g.units[foe.id], 'the echoed Genesis hit the adjacent foe').toBeUndefined()
  })

  it('a silenced/disabled imp does not echo', () => {
    const { g, imp, foe } = setup()
    imp.silenced = true
    killUnit(g, imp.id)
    expect(g.prompts.length).toBe(0)
    expect(g.units[imp.id]).toBeUndefined()
    expect(g.units[foe.id]).toBeDefined()
  })

  it('a silenced Geistwood grants nothing', () => {
    const { g, imp, foe } = setup()
    const site = Object.values(g.sites).find((s) => s.name === 'The Geistwood')!
    g.flow = { ...(g.flow ?? {}), siteSilences: [{ siteIds: [site.id] }] }
    killUnit(g, imp.id)
    expect(g.prompts.length).toBe(0)
    expect(g.units[imp.id]).toBeUndefined()
    expect(g.units[foe.id]).toBeDefined()
  })

  it('two imps dying in one simultaneous damage event each get their echo (deferred deaths)', () => {
    const { g, imp, foe } = setup()
    const imp2 = summonCard(g, 0, 'Vile Imp', 2, 2); imp2.enteredTurn = -1
    const foe2 = summonCard(g, 1, 'Bone Jumble', 2, 3); foe2.enteredTurn = -1
    runDamageEvent(g, () => {
      dealDamageToUnit(g, imp, 5, 1)
      dealDamageToUnit(g, imp2, 5, 1)
      expect(g.units[imp.id], 'deaths wait for the event to close').toBeDefined()
    })
    checkStateBased(g)
    const echoes = g.prompts.filter((q) => q.kind === 'chooseTargets' && q.player === 0)
    expect(echoes.length, 'one echo prompt per dying imp').toBe(2)
    answer(g, [foe.id])
    answer(g, [foe2.id])
    expect(g.units[foe.id]).toBeUndefined()
    expect(g.units[foe2.id]).toBeUndefined()
    expect(g.units[imp.id]).toBeUndefined()
    expect(g.units[imp2.id]).toBeUndefined()
  })

  it('killed as it enters (before its Genesis): only the Deathrite echo fires, the Genesis is ignored', () => {
    const { g, imp: old, foe } = setup()
    delete g.units[old.id] // this test casts its own imp
    // a stand-in entry trigger: an observer that kills whatever minion enters (resolves before the Genesis)
    const watcher = summonCard(g, 1, 'Bone Jumble', 4, 4); watcher.enteredTurn = -1
    const script = getScript('Bone Jumble')! as any
    const prev = script.onUnitEnters
    script.onUnitEnters = (ctx: any, entered: any) => { if (entered.name === 'Vile Imp') killUnit(ctx.state, entered.id) }
    try {
      giveMana(g, 0, 20); waiveThreshold(g, 0)
      const av = avatarOf(g, 0); av.x = 2; av.y = 2
      const cardId = injectToHand(g, 0, 'Vile Imp')
      act(g, 0, { t: 'castSpell', cardId, casterId: av.id, at: { x: 2, y: 2 }, targets: [foe.id] })
    } finally { script.onUnitEnters = prev }
    const imp = Object.values(g.units).find((u) => u.name === 'Vile Imp')
    const echo = g.prompts.find((q) => q.kind === 'chooseTargets' && q.player === 0)
    expect(echo, 'the dying imp gets its Geistwood echo').toBeDefined()
    expect(g.units[foe.id], 'the cast Genesis is ignored — its minion already died').toBeDefined()
    expect(g.units[foe.id].damage).toBe(0)
    answer(g, [foe.id])
    settlePrompts(g)
    expect(g.units[foe.id], 'only the echo hit it').toBeUndefined()
    expect(imp && g.units[imp.id]).toBeFalsy()
  })

  it('elsewhere (not at The Geistwood) the imp has no Deathrite', () => {
    const g = newGame() as GameState; keepBoth(g)
    placeSite(g, 0, 'Rustic Village', 2, 2)
    const imp = summonCard(g, 0, 'Vile Imp', 2, 2); imp.enteredTurn = -1
    summonCard(g, 1, 'Bone Jumble', 2, 3)
    killUnit(g, imp.id)
    expect(g.prompts.length).toBe(0)
    expect(g.units[imp.id]).toBeUndefined()
  })
})
