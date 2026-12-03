// The game log grouped by turn (a header per turn, lines marked by whose they are and what happened, "You
// draw" not "You draws"), and an attack shown on the board as it happens: the target ringed, a callout
// naming attacker and target and whether it can be defended.
import { describe, it, expect, afterEach } from 'vitest'
import { GameHarness } from './harness'
import { sweepBoardBase } from './domaudit'
import { hotseatViewpoint } from '../src/App'
import { logKind, youGrammar } from '../src/components/Game'
import '../../../packages/shared/src/cards/scripts/index'

let active: GameHarness | null = null
afterEach(() => { active?.unmount(); active = null })

describe('the game log', () => {
  it('names what each line is about', () => {
    expect(logKind('Morgana le Fay attacks Troll Bridge!')).toBe('attack')
    expect(logKind("Morgana le Fay has Stealth: this attack can't be defended.")).toBe('attack')
    expect(logKind('Foot Soldiers dies.')).toBe('death')
    expect(logKind('Troll Bridge is struck for 3.')).toBe('damage')
    expect(logKind('Alice casts Fireball.')).toBe('cast')
    expect(logKind('Wild Fanatic moves to c2.')).toBe('move')
    expect(logKind('Bob draws a card from their spellbook.')).toBe('draw')
    expect(youGrammar('You draws 3 cards from their atlas.')).toBe('You draw 3 cards from your atlas.')
    expect(youGrammar('You keeps their hand.')).toBe('You keep your hand.')
    expect(youGrammar('You banishes their minion.'), "the opponent's stays theirs").toBe('You banish their minion.')
    expect(youGrammar('You loses 3 life (now 15).')).toBe('You lose 3 life (now 15).')
    expect(youGrammar('You passes.')).toBe('You pass.')
    expect(youGrammar('Bob draws a card.'), 'only "You"').toBe('Bob draws a card.')
  })

  it("splits the log: the opponent's actions on top, yours below, each turn opening with a divider", () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g), opp = 1 - me
    g.players[me].name = 'You'; g.players[opp].name = 'Computer'
    g.log = [
      { turn: 1, player: null, msg: 'Both players may mulligan.' },
      { turn: 2, player: null, msg: '— Turn 2: You —' },
      { turn: 2, player: me, msg: 'You draws a card from their spellbook.' },
      { turn: 3, player: null, msg: '— Turn 3: Computer —' },
      { turn: 3, player: opp, msg: 'Foot Soldiers attacks Rustic Village!' },
      { turn: 3, player: opp, msg: "Foot Soldiers has Stealth: this attack can't be defended." },
      { turn: 3, player: null, msg: 'Rustic Village is struck for 2.' }, // no player: the turn's owner
    ]
    localStorage.setItem('sorcery-log-place', 'side') // the log kept in the side column
    const h = new GameHarness(g).mount(); active = h
    localStorage.removeItem('sorcery-log-place')
    const halves = [...h.container.querySelectorAll('.sidebar [data-log-half]')] as HTMLElement[]
    expect(halves.map((x) => x.querySelector('.loghalf-title')!.textContent), 'the opponent on top, you below').toEqual(['Computer', 'You'])
    const [theirs, mine] = halves
    expect(theirs.className).toContain('theirs'); expect(mine.className).toContain('mine')
    expect(mine.textContent).toContain('You draw a card from your spellbook')
    expect(mine.textContent).not.toContain('attacks')
    expect(theirs.querySelectorAll('.logline.k-attack')).toHaveLength(2)
    expect(theirs.textContent, "a line with no player goes to the turn's owner").toContain('Rustic Village is struck for 2')
    expect([...theirs.querySelectorAll('.logdivider')].map((d) => d.textContent)).toEqual(['Turn 3'])
    expect([...mine.querySelectorAll('.logdivider')].map((d) => d.textContent)).toEqual(['Turn 2'])
    expect(theirs.textContent, 'before the first turn: both halves').toContain('Both players may mulligan')
    expect(mine.textContent).toContain('Both players may mulligan')
  })
})

describe('an attack on the board', () => {
  const attack = (g: any, over: Record<string, unknown>) => {
    g.flow = { ...(g.flow ?? {}), lastAttack: { seq: (g.flow?.lastAttack?.seq ?? 0) + 1, turn: g.turn, attacker: 'Morgana le Fay', by: 1, from: { x: 2, y: 2 }, at: { x: 2, y: 1 }, target: 'Troll Bridge', targetIsSite: true, noDefence: null, defenders: 0, ...over } }
  }
  it('shows who attacks what, and that a Stealth attack cannot be defended', () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    const h = new GameHarness(g).mount(); active = h
    expect(h.container.querySelector('[data-attack-mark]')).toBeNull()
    attack(g, { by: 1 - me, noDefence: 'stealth' }); h.rerender()
    const mark = h.container.querySelector('[data-attack-mark]')!
    expect(mark.className).toContain('theirs')
    expect(mark.textContent).toContain('Morgana le Fay attacks Troll Bridge')
    expect(mark.textContent).toContain("Stealth: can't be defended")
  })

  it('asks you to choose defenders when you can; your own attack is marked as yours', () => {
    const g = sweepBoardBase() as any
    const me = hotseatViewpoint(g)
    const h = new GameHarness(g).mount(); active = h
    attack(g, { by: 1 - me, defenders: 2 }); h.rerender()
    expect(h.container.querySelector('[data-attack-mark]')!.textContent).toContain('Choose your defenders')
    attack(g, { by: me, defenders: 0 }); h.rerender()
    const mine = h.container.querySelector('[data-attack-mark]')!
    expect(mine.className).toContain('mine')
    expect(mine.textContent).toContain('No unit could defend')
  })

  it('an attack from before the screen opened is not replayed', () => {
    const g = sweepBoardBase() as any
    attack(g, { by: 1 })
    const h = new GameHarness(g).mount(); active = h
    expect(h.container.querySelector('[data-attack-mark]')).toBeNull()
  })
})
