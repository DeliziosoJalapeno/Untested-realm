// Dream-Quest FAQ tests.
//
// FAQ 1: "Can I cast this on my Avatar? … If you cast this on your Avatar, it will have no effect." — the
//   Avatar is a LEGAL target (an allied Spellcaster unit), the spell just does nothing: avatars can't be
//   disabled, so it never falls asleep.
//
// FAQ 2: an allied Spellcaster minion (not a non-spellcaster) can be put to sleep.
//   A filter on the spec gates to spellcasters only.
//
// ENGINE GAP (not testable from m51.ts alone, engine edits required):
//   Spellcaster ARTIFACTS (e.g. Char Omphalos) and spellcaster SITES (e.g. River of Flame)
//   cannot yet be targeted. Supporting them requires:
//     1. A new mixed target type (or separate artifact/site specs) in casting.ts.
//     2. Engine-side disabled state: site.counters.asleep suppressing threshold in affinity(),
//        artifact.counters.asleep suppressing casting in resolveCaster().
//   Until that engine work lands, only minion spellcasters are covered.
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, placeSite, castMagic, waiveThreshold, answer, act, settlePrompts } from './helpers'
import { validateTarget } from '../src/engine/casting'
import { getScript } from '../src'
import type { GameState } from '../src'
import '../src/cards/scripts/index'

/** end player 0's turn, let player 1 pass, and start player 0's next turn */
function nextOwnTurn(g: GameState) {
  act(g, 0, { t: 'endTurn' })
  settlePrompts(g)
  act(g, 1, { t: 'endTurn' })
}

describe('Dream-Quest FAQ 1 — casting it on your Avatar is legal but has no effect', () => {
  it('the allied avatar is a legal target', () => {
    const g: GameState = newGame(); keepBoth(g)
    const myAv = g.units[g.players[0].avatarUnitId]
    const spec = getScript('Dream-Quest')!.targets![0]
    expect(validateTarget(g, spec, { unit: myAv.id }, myAv, 0), 'the Avatar is an allied Spellcaster unit').toBeNull()
  })
})

describe('Dream-Quest FAQ 2 — Spellcaster minion can be put to sleep', () => {
  it('accepts a Spellcaster minion as a valid target', () => {
    const g: GameState = newGame(); keepBoth(g)
    const caster = g.units[g.players[0].avatarUnitId]
    const wizard = summonCard(g, 0, 'Skeleton Mage', 2, 2) // has Spellcaster keyword
    const spec = getScript('Dream-Quest')!.targets![0]
    expect(validateTarget(g, spec, { unit: wizard.id }, caster, 0), 'Spellcaster minion is a valid target').toBeNull()
  })

  it('rejects a non-Spellcaster minion', () => {
    const g: GameState = newGame(); keepBoth(g)
    const caster = g.units[g.players[0].avatarUnitId]
    const soldier = summonCard(g, 0, 'Foot Soldier', 2, 2) // no Spellcaster keyword
    const spec = getScript('Dream-Quest')!.targets![0]
    const reason = validateTarget(g, spec, { unit: soldier.id }, caster, 0)
    expect(reason, 'non-Spellcaster minion must be rejected').not.toBeNull()
  })

  it('onCast disables the Spellcaster and marks it asleep', () => {
    const g: GameState = newGame(); keepBoth(g); waiveThreshold(g, 0)
    placeSite(g, 0, 'Rustic Village', 2, 2)
    const wizard = summonCard(g, 0, 'Skeleton Mage', 2, 2)

    castMagic(g, 0, 'Dream-Quest', { targets: [wizard.id] })

    expect(wizard.disabled, 'wizard is disabled immediately').toBe(true)
    expect(wizard.counters?.asleep, 'wizard has the asleep counter').toBe(1)
  })

  it('startOfTurn prompts to wake the dreamer; yes grants a spellbook card', () => {
    const g: GameState = newGame(); keepBoth(g); waiveThreshold(g, 0)
    placeSite(g, 0, 'Rustic Village', 2, 2)
    const wizard = summonCard(g, 0, 'Skeleton Mage', 2, 2)

    castMagic(g, 0, 'Dream-Quest', { targets: [wizard.id] })

    nextOwnTurn(g)

    // Should prompt: wake the dreamer?
    expect(g.prompts[0]?.kind, 'wake-up yesNo prompt appears').toBe('yesNo')

    const spellbookCard0 = g.players[0].spellbook[0]
    answer(g, true) // yes, wake
    expect(g.prompts[0]?.kind, 'spellbook search prompt appears').toBe('chooseCards')
    answer(g, [0]) // pick index 0

    expect(wizard.disabled, 'wizard is no longer disabled after waking').toBeUndefined()
    expect(wizard.counters?.asleep, 'asleep counter removed after waking').toBeFalsy()
    expect(g.players[0].hand, 'a card from the spellbook is now in hand').toContain(spellbookCard0)
  })

  it('if the dreamer was hurt (asleep counter removed) before wake-up, no prize is offered', () => {
    const g: GameState = newGame(); keepBoth(g); waiveThreshold(g, 0)
    placeSite(g, 0, 'Rustic Village', 2, 2)
    const wizard = summonCard(g, 0, 'Skeleton Mage', 2, 2)

    castMagic(g, 0, 'Dream-Quest', { targets: [wizard.id] })

    // Simulate the wizard being hurt — remove the asleep counter
    if (wizard.counters) delete wizard.counters.asleep
    wizard.disabled = undefined

    nextOwnTurn(g)

    // the delayed trigger fires, but sees no asleep counter — no prompt
    expect(g.prompts.some((p) => p.kind === 'yesNo'), 'no wake-up prompt when dreamer was already woken by damage').toBe(false)
  })

  // The wake-up is the spell's delayed trigger, not the card's: it comes even when the card is no longer in
  // the cemetery (banished, a Deathspeaker copy, a borrowed cast), and it is the only start-of-turn trigger.
  it('the dreamer is offered the wake-up even when the Dream-Quest card has left the cemetery', () => {
    const g: GameState = newGame(); keepBoth(g); waiveThreshold(g, 0)
    placeSite(g, 0, 'Rustic Village', 2, 2)
    const wizard = summonCard(g, 0, 'Skeleton Mage', 2, 2)
    castMagic(g, 0, 'Dream-Quest', { targets: [wizard.id] })
    g.players[0].cemetery = [] // the card is gone

    nextOwnTurn(g)
    expect(g.prompts[0]?.kind, 'wake-up yesNo prompt appears, with no order prompt first').toBe('yesNo')
    answer(g, true)
    expect(wizard.counters?.asleep).toBeFalsy()
    expect(g.flow?.delayedStarts ?? [], 'the trigger fired once').toEqual([])
  })
})
