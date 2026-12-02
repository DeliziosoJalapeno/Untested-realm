// 📦 Packages: browse curated card packages (shared/src/cards/cardPackages.ts) and add one to the deck being
// built in a click. Packages built for the deck's avatar come first, then those that need no new element.
import { useMemo, useState } from 'react'
import {
  CARD_PACKAGES,
  PACKAGE_GROUPS,
  packageChanges,
  packageElements,
  packageFit,
  packageImpact,
  cardImpact,
  type CardPackage,
  type DeckList,
  type PackageGroup,
} from '@sorcery/shared'

const ELEMENT_ICON: Record<string, string> = { air: '🌬', earth: '🪨', fire: '🔥', water: '💧' }
const ELEMENT_NAME: Record<string, string> = { air: 'Air', earth: 'Earth', fire: 'Fire', water: 'Water' }

const count = (r: Record<string, number> | undefined) => Object.values(r ?? {}).reduce((a, b) => a + b, 0)

export default function PackagePicker({ deck, onAdd, onHover }: {
  deck: DeckList
  /** add this package to the deck */
  onAdd: (pkg: CardPackage) => void
  onHover: (name: string | null) => void
}) {
  const [group, setGroup] = useState<PackageGroup | 'all'>('all')
  const [open, setOpen] = useState<string | null>(null)

  const list = useMemo(() => {
    const rank = (p: CardPackage) => { const f = packageFit(p, deck); return f.forAvatar ? 0 : f.newElements.length ? 2 : 1 }
    return CARD_PACKAGES.map((p, i) => ({ p, i }))
      .filter(({ p }) => group === 'all' || p.group === group)
      .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
      .map(({ p }) => p)
  }, [deck, group])

  return (
    <div className="db-packages" data-packages>
      <div className="db-pkg-groups">
        {(['all', ...PACKAGE_GROUPS] as const).map((g) => (
          <button key={g} data-pkg-group={g} className={group === g ? 'selected' : ''} onClick={() => setGroup(g)}>
            {g === 'all' ? 'All' : g}
          </button>
        ))}
      </div>
      <div className="db-pkg-list">
        {list.map((p) => {
          const fit = packageFit(p, deck)
          const els = packageElements(p)
          const isOpen = open === p.id
          const changes = isOpen ? packageChanges(deck, p) : []
          const adds = changes.reduce((n, c) => n + (c.to - c.from), 0)
          const imp = packageImpact(p)
          const size = count(p.cards) + count(p.collection)
          return (
            <div key={p.id} className={`db-pkg${isOpen ? ' open' : ''}`} data-pkg={p.id}>
              <button className="db-pkg-head" data-pkg-toggle={p.id} onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen}>
                <span className="db-pkg-icon">{p.icon}</span>
                <span className="db-pkg-title">
                  <b>{p.name}</b>
                  <span className="db-pkg-summary">{p.summary}</span>
                </span>
                <span className="db-pkg-meta">
                  {fit.forAvatar && <span className="db-pkg-badge avatar" title={`Built for ${deck.avatar}`}>★ {deck.avatar}</span>}
                  {fit.newElements.length > 0 && (
                    <span className="db-pkg-badge new" title="Your spellbook doesn't play this element yet">+ {fit.newElements.map((e) => ELEMENT_NAME[e]).join(', ')}</span>
                  )}
                  <span className="db-pkg-els" title="Elements its cards need (highest threshold)">
                    {Object.entries(els).map(([e, v]) => <span key={e}>{ELEMENT_ICON[e]}{v! > 1 ? v : ''}</span>)}
                  </span>
                  <span className="db-pkg-size">{size} card{size === 1 ? '' : 's'}</span>
                  {count(p.cards) > 0 && (
                    <span className={`db-pkg-imp ${imp > 0 ? 'pos' : imp < 0 ? 'neg' : ''}`} title="Play Sorcery Online: average win rate when these cards are drawn minus when they aren't (percentage points)">
                      {imp > 0 ? '+' : ''}{imp}
                    </span>
                  )}
                </span>
              </button>
              {isOpen && (
                <div className="db-pkg-body" data-pkg-body={p.id}>
                  <p className="db-pkg-notes">{p.notes}</p>
                  <ul className="db-pkg-cards">
                    {[...Object.entries(p.cards).map(([n, q]) => [n, q, false] as const), ...Object.entries(p.collection ?? {}).map(([n, q]) => [n, q, true] as const)].map(([n, q, coll]) => {
                      const c = changes.find((x) => x.name === n)
                      const imp1 = coll ? 0 : cardImpact(n)
                      return (
                        <li key={n} onMouseEnter={() => onHover(n)} onMouseLeave={() => onHover(null)} data-pkg-card={n}>
                          <span>{q}× {n}{coll && <i className="db-pkg-coll"> collection</i>}</span>
                          <span className="db-pkg-cardnote">
                            {!c ? <span className="ok">✓ already in</span>
                              : c.to === c.from ? <span className="warn">at its copy limit ({c.from})</span>
                              : <>{c.from > 0 ? `${c.from} → ${c.to}` : `+${c.to}`}{c.to < c.wanted && <span className="warn"> (limit {c.to})</span>}</>}
                            {imp1 !== 0 && <span className={`db-pkg-imp ${imp1 > 0 ? 'pos' : 'neg'}`}>{imp1 > 0 ? '+' : ''}{imp1}</span>}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="db-pkg-actions">
                    <button className="db-add" data-pkg-add={p.id} disabled={adds === 0} onClick={() => onAdd(p)}>
                      {adds === 0 ? 'Already in this deck' : `Add ${adds} card${adds === 1 ? '' : 's'} to ${deck.name || 'this deck'}`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="db-pkg-credit">Picks from 204 tournament decklists and Play Sorcery Online's card statistics (numbers: win rate when drawn minus when not drawn).</div>
    </div>
  )
}
