// Shield Maidens: "Nearby allies take 1 less damage." Sister Stefánia: "Other nearby minions are silenced."
// The silence is a continuous static, but the unit's `silenced` flag was only refreshed after the whole
// action, so Maidens that STEPPED into Stefánia's reach and fought there still shaved 1 off that fight's
// strikes. A unit at rest is now judged by the silencers around it at once. (Walking in to DEFEND was already
// right; kept as a guard.)
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, summonCard, act, fillSites, settlePrompts, answer } from './helpers'
import { type GameState, type UnitState } from '../src'
import { checkStateBased } from '../src/engine/effects'
import '../src/cards/scripts/index'

const old = (u: UnitState) => { u.enteredTurn = -1; return u }
function board() { const g = newGame() as GameState; keepBoth(g); fillSites(g, 0); return g }
const at = (x: number, y: number) => ({ x, y, region: 'surface' as const })

describe('Shield Maidens arriving beside Sister Stefánia', () => {
  it('Maidens that step beside her and fight take the full strike back', () => {
    const g = board()
    old(summonCard(g, 0, 'Sister Stefánia', 2, 1))
    const jumble = old(summonCard(g, 0, 'Bone Jumble', 3, 2))
    act(g, 0, { t: 'endTurn' } as any); settlePrompts(g)
    const maidens = old(summonCard(g, 1, 'Shield Maidens', 4, 2)); checkStateBased(g)
    expect(maidens.silenced).toBeFalsy()
    act(g, 1, { t: 'moveAttack', unitId: maidens.id, path: [at(3, 2)], attack: { unit: jumble.id } } as any)
    settlePrompts(g)
    expect(maidens.silenced).toBe(true)
    expect(maidens.damage).toBe(1)
  })

  it('Maidens that walk beside her to defend get no reduction', () => {
    const g = board()
    old(summonCard(g, 0, 'Sister Stefánia', 2, 1))
    const attacker = old(summonCard(g, 0, 'Bone Jumble', 3, 2))
    const ally = old(summonCard(g, 1, 'Stygian Archers', 3, 2))
    const maidens = old(summonCard(g, 1, 'Shield Maidens', 4, 2)); checkStateBased(g)
    expect(maidens.silenced).toBeFalsy()
    act(g, 0, { t: 'moveAttack', unitId: attacker.id, path: [], attack: { unit: ally.id } } as any)
    expect(g.prompts[0]?.kind).toBe('defend')
    answer(g, [maidens.id])
    settlePrompts(g) // the Jumble's 1 damage goes to the Maidens (first of its allocation candidates)
    expect(maidens.silenced).toBe(true)
    expect(maidens.damage).toBe(1)
  })
})
