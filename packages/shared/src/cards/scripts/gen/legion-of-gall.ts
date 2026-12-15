import { registerScript, type EffectAPI } from '../registry'
import { pushLog, opponent } from '../../../engine/effects'
import { payZoneToll, collectionNames, banishFromCollection } from '../../../engine/statics'
import type { PlayerId } from '../../../engine/types'

// ------------------------------------------------------------ Legion of Gall ----
// 'Airborne / Genesis → Look at a collection and banish three cards from it.'
function gallAsk(ctx: EffectAPI, target: PlayerId, taken: string[]): void {
  // the cards still in the (looked-at) collection: each banished card is one copy, so a name with copies
  // left can be picked again
  const names = collectionNames(ctx.state, target)
  if (taken.length >= 3 || names.length === 0) {
    pushLog(
      ctx.state,
      ctx.controller,
      taken.length ? `The Legion of Gall carries off: ${taken.join(', ')}.` : 'That collection has nothing to banish.',
    )
    return
  }
  // render the looked-at collection as a clickable card grid (like the mulligan / Malleus
  // picker), not a free-text field. `names` is sent only to the caster (prompt data is
  // private), so "look at a collection" doesn't leak to the opponent.
  ctx.ask(
    {
      kind: 'nameCard',
      title: `Legion of Gall: banish which card from ${ctx.state.players[target].name}'s collection? (${taken.length}/3)`,
      data: { names, fromCollection: target === ctx.controller },
    },
    'gall',
    { target, taken },
  )
}

registerScript('Legion of Gall', {
  genesis: (ctx) => {
    // a computer player always raids the opponent (banning its own cards is never the play)
    ctx.ask({ kind: 'chooseOption', title: 'The Legion raids whose collection?', data: { options: ['yours', "your opponent's"], botChoice: "your opponent's" } }, 'whose')
  },
  conts: {
    whose: (ctx, _c, choice) => {
      const target = (choice === "your opponent's" ? opponent(ctx.controller) : ctx.controller) as PlayerId
      if (!payZoneToll(ctx.state, ctx.controller)) {
        return pushLog(ctx.state, ctx.controller, 'The Bureau of Occult Control demands (2) for collection access.')
      }
      gallAsk(ctx, target, [])
    },
    gall: (ctx, c, name) => {
      const target = c.target as PlayerId
      const taken = c.taken as string[]
      if (typeof name === 'string' && collectionNames(ctx.state, target).includes(name)) {
        banishFromCollection(ctx.state, target, name)
        gallAsk(ctx, target, [...taken, name])
      } else {
        gallAsk(ctx, target, taken)
      }
    },
  },
})
