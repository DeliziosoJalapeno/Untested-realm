// Every attack is recorded in flow.lastAttack for the board to show (an arrow from where the attacker came,
// the target ringed, a callout), with why nobody was asked to defend it. A Stealth attack (or a "can't be
// defended" one) also says so in the log: in play, an attack the defender never got a say in looked like a
// bug ("my Phase Assassin was never offered to defend my Troll Bridge" — the attacker, Morgana, had Stealth).
import { describe, it, expect } from 'vitest'
import { newGame, keepBoth, act, summonCard, placeSite } from './helpers'

function board() {
  const g: any = newGame(); keepBoth(g)
  const site = placeSite(g, 1, 'Rustic Village', 2, 2) // the defender's site under attack
  placeSite(g, 0, 'Rustic Village', 2, 1)
  const attacker = summonCard(g, 0, 'Foot Soldiers', 2, 1); attacker.enteredTurn = -1
  const guard = summonCard(g, 1, 'Foot Soldiers', 3, 2); guard.enteredTurn = -1 // one step from the site
  placeSite(g, 1, 'Rustic Village', 3, 2)
  return { g, site, attacker, guard }
}

describe('attacks are recorded for the board, with why nobody defends', () => {
  it('a normal attack: where it came from, the target, and how many could defend', () => {
    const { g, site, attacker, guard } = board()
    act(g, 0, { t: 'moveAttack', unitId: attacker.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } } as any)
    expect(g.prompts[0]?.kind, 'the defender is asked').toBe('defend')
    expect(g.prompts[0].data.candidates).toContain(guard.id)
    expect(g.flow.lastAttack).toMatchObject({ seq: 1, attacker: 'Foot Soldiers', by: 0, from: { x: 2, y: 1 }, at: { x: 2, y: 2 }, target: 'Rustic Village', targetIsSite: true, noDefence: null })
    expect(g.flow.lastAttack.defenders, 'as many as were offered (the guard, and the avatar in reach)').toBe(g.prompts[0].data.candidates.length)
    expect(g.log.some((e: any) => /can't be defended/.test(e.msg))).toBe(false)
  })

  it("a Stealth attack: nobody is asked, and the log says why", () => {
    const { g, site, attacker } = board()
    attacker.stealth = true
    act(g, 0, { t: 'moveAttack', unitId: attacker.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } } as any)
    expect(g.prompts.find((p: any) => p.kind === 'defend'), 'no defend prompt').toBeUndefined()
    expect(g.flow.lastAttack).toMatchObject({ noDefence: 'stealth', attacker: 'Foot Soldiers' })
    const msgs = g.log.map((e: any) => e.msg)
    const i = msgs.findIndex((m: string) => /attacks Rustic Village/.test(m))
    expect(msgs[i + 1], 'right after the attack line').toBe("Foot Soldiers has Stealth: this attack can't be defended.")
    expect(attacker.stealth, 'attacking still spends the Stealth').toBeFalsy()
  })

  it('counts up, so the board can tell one attack from the next', () => {
    const { g, site, attacker } = board()
    attacker.stealth = true
    act(g, 0, { t: 'moveAttack', unitId: attacker.id, path: [{ x: 2, y: 2, region: 'surface' }], attack: { site: site.id } } as any)
    const first = g.flow.lastAttack.seq
    expect(first).toBe(1)
  })
})
