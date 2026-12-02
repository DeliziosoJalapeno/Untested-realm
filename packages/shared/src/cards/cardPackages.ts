// Card packages: groups of cards that do one job together, for dropping into a deck in one go from the deck
// builder (📦 Packages). Picked from the tournament decklists Meta Lab has collected (204 lists, Jan to Nov 2026:
// how often each avatar's and element's lists play a card) and Play Sorcery Online's card statistics (44,465
// games: win rate when the card is drawn against when it isn't). Avatar packages hold what that avatar's
// tournament lists agree on; the others are built around a keyword or a job (Charge, crossing the edges,
// removal, sites). Copies follow the tournament lists' usual counts. Adding a package raises each card to the
// package's count, never above the card's copy limit, and never lowers a count you already have.
import { findCard } from './db'
import { cardImpact } from './pso'
import { getScript } from './scripts/registry'
import { deckCopyLimit, type DeckList } from '../engine/decks'
import type { Element } from '../engine/types'

export type PackageGroup = 'Creatures' | 'Avatar' | 'Removal & answers' | 'Card flow' | 'Sites' | 'Collection'
export const PACKAGE_GROUPS: PackageGroup[] = ['Creatures', 'Avatar', 'Removal & answers', 'Card flow', 'Sites', 'Collection']
const ELEMENTS: Element[] = ['air', 'earth', 'fire', 'water']

export interface CardPackage {
  id: string
  name: string
  icon: string
  group: PackageGroup
  /** one line: what the package does */
  summary: string
  /** how to use it, what to pair it with, and where the picks come from */
  notes: string
  /** avatars it is built for (avatar packages), or that use it best */
  avatars?: string[]
  /** spells and sites → copies. Sites go to the atlas (or the spellbook for avatars that keep sites there). */
  cards: Record<string, number>
  /** cards for the deck's collection (Toolbox targets, Imposter's masks) */
  collection?: Record<string, number>
}

export const CARD_PACKAGES: CardPackage[] = [
  // ── Creatures ──────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'fire-charge', name: 'Fire Charge rush', icon: '🔥', group: 'Creatures',
    summary: 'Cheap Fire creatures with Charge that hit the turn they land.',
    notes: 'The attackers Fire Necromancer, Pathfinder and Interrogator tournament lists share: War Horse, Redcap Powries, Saracen Raiders and Quarrelsome Kobolds are each in 55 to 91 of the 204 lists, and Wild Fanatic is the other one-Fire Charge two-drop. Needs a Fire main colour: Redcap Powries and Saracen Raiders want two Fire. Redcap Powries die if they haven\'t attacked by the end of your turn, so cast them when they can hit something.',
    avatars: ['Necromancer', 'Pathfinder', 'Interrogator'],
    cards: { 'War Horse': 3, 'Wild Fanatic': 4, 'Redcap Powries': 3, 'Saracen Raiders': 3, 'Quarrelsome Kobolds': 3 },
  },
  {
    id: 'fire-splash', name: 'Fire splash: one-Fire hitters', icon: '🧨', group: 'Creatures',
    summary: 'Aggressive two- and three-drops that need only one Fire, for a deck whose main colour is something else.',
    notes: 'Run with Ruins (Air/Fire), Oasis (Fire/Water) or Steppe (Earth/Fire) so one Fire comes easily. Vile Imp (+2.1 when drawn on Play Sorcery Online, +11.7 in Interrogator decks) and Quarrelsome Kobolds (+2.2) are the strongest of the four; War Horse can carry an ally with it.',
    avatars: ['Interrogator', 'Imposter'],
    cards: { 'War Horse': 3, 'Wild Fanatic': 4, 'Vile Imp': 3, 'Quarrelsome Kobolds': 3 },
  },
  {
    id: 'north-south', name: 'North–South edge crossers', icon: '↕️', group: 'Creatures',
    summary: 'Units that move or shoot across the top and bottom edges of the realm, straight into the enemy\'s back line.',
    notes: 'Sissi Marksmen shoot across the top and bottom edges; Jussi Puffins (Airborne) move across all four; Polar Bears move across the top and bottom; Ruler of Thul gives every ally that movement (and Charge). Polar Explorers give it to allies on their site, Aino steps across to gain Stealth. Air and Water: Lighthouse covers both. Flat Realm Society shuts it all off.',
    avatars: ['Interrogator', 'Avatar of Air'],
    cards: { 'Sissi Marksmen': 3, 'Jussi Puffins': 3, 'Polar Bears': 3, 'Ruler of Thul': 1, 'Polar Explorers': 1, 'Aino': 1 },
  },
  {
    id: 'globe-edges', name: 'Magellan Globe edges (Air/Fire)', icon: '🌐', group: 'Creatures',
    summary: 'Connect opposite edges with Magellan Globe so any creature can cross, plus long-range shooters.',
    notes: 'For decks without Water: Magellan Globe (colourless) connects opposite edges for both players, so your Charge creatures cross too. It helps the opponent the same way, it is an Elite (taxed by Court of Equity), and it scores -2.6 when drawn in Interrogator decks, so test it before relying on it.',
    avatars: ['Interrogator'],
    cards: { 'Magellan Globe': 2, 'Sissi Marksmen': 3, 'The White Death': 1 },
  },
  {
    id: 'air-evasion', name: 'Air evasion: fliers and voidwalkers', icon: '🦇', group: 'Creatures',
    summary: 'Airborne and Voidwalk attackers that go over or around blockers.',
    notes: 'The Avatar of Air tournament core (Phase Assassin, Gibbous Nightgaunts, Gyre Hippogriffs and Daperyll Vampire are each in 76-88% of its lists) with Cloud Spirit and Forsaken as cheap fliers. Phase Assassin gains Stealth whenever he enters the void. A unit starting in the void can\'t step diagonally (Airborne only works on the surface).',
    avatars: ['Avatar of Air', 'Interrogator'],
    cards: { 'Phase Assassin': 3, 'Gibbous Nightgaunts': 3, 'Gyre Hippogriffs': 3, 'Daperyll Vampire': 3, 'Cloud Spirit': 2, 'Forsaken': 2 },
  },
  {
    id: 'air-ranged', name: 'Air ranged', icon: '🏹', group: 'Creatures',
    summary: 'Ranged Air minions that shoot from behind the front line.',
    notes: 'Stygian Archers (88% of Avatar of Air lists) make a Skeleton for each kill; Skirmishers of Mu shoot during their move; Sling Pixies fly and take no damage from units with 4 or more power; The White Death has Ranged 3 and Stealth, and is Lethal while Stealthed.',
    avatars: ['Avatar of Air', 'Interrogator'],
    cards: { 'Stygian Archers': 3, 'Skirmishers of Mu': 3, 'Sling Pixies': 2, 'The White Death': 1 },
  },
  {
    id: 'earth-midrange', name: 'Earth midrange core', icon: '🪨', group: 'Creatures',
    summary: 'The Earth minions Geomancer, Sorcerer, Archimago and Deathspeaker lists agree on.',
    notes: 'Gargantula is the highest-rated card in the field (+6.4 when drawn) and Archangel Michael +4.5; both are in every Geomancer list. Root Spider disables minions above it, Sister Stefánia silences everything nearby, Order of the White Wing stops tokens, Arjaro Exorcist answers auras and Spirits.',
    avatars: ['Geomancer', 'Sorcerer', 'Archimago', 'Deathspeaker'],
    cards: { 'Autumn Unicorn': 3, 'Root Spider': 3, 'Gargantula': 2, 'Pudge Butcher': 2, 'Order of the White Wing': 2, 'Arjaro Exorcist': 2, 'Sister Stefánia': 1, 'Archangel Michael': 1 },
  },
  {
    id: 'water-control', name: 'Water control core', icon: '🌊', group: 'Creatures',
    summary: 'The Water minions and spells that take over a board: lures, steals and Atlantean Fate.',
    notes: 'What Water lists play most: Atlantean Fate (88%, +4.6), Sacred Stag (84%), Lugbog Cat (79%, cast to any water site), Abaddon Succubus (78%, +3.2), Coy Nixie (69%) and Mesmerism. Atlantean Fate floods non-Ordinary sites only: a unit standing on an Ordinary land site can\'t be submerged.',
    avatars: ['Necromancer', 'Imposter', 'Druid'],
    cards: { 'Atlantean Fate': 1, 'Sacred Stag': 2, 'Lugbog Cat': 3, 'Abaddon Succubus': 2, 'Coy Nixie': 3, 'Mesmerism': 1 },
  },
  {
    id: 'water-bounce', name: 'Bounce and tempo', icon: '↩️', group: 'Creatures',
    summary: 'Send big enemy minions back to hand or pull them out of position, and keep drawing.',
    notes: 'For aggressive decks that can\'t fight a big blocker head-on. Riptide pulls a unit next to a water site into it and draws a card; Upwelling returns every minion and artifact on a site to its owner\'s hand; Scatter pushes everything at a location; Fey Changeling can be summoned to any site and return a minion.',
    avatars: ['Interrogator'],
    cards: { 'Riptide': 3, 'Upwelling': 2, 'Scatter': 1, 'Fey Changeling': 2 },
  },

  // ── Avatars ───────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'archimago-fuel', name: 'Archimago: cheap magics to banish', icon: '📜', group: 'Avatar',
    summary: 'Cheap Earth magics that do something useful and then feed Archimago\'s "banish three magics → cast a copy".',
    notes: 'What the 21 Archimago tournament lists run (Earth/Fire; each card in 90-100% of them): Common Sense fetches any Ordinary card, Landmass ramps, Gift of the Wolf draws, Bury and Dispel answer threats, Divine Healing buys time, Tithe draws three sites. Pair with "Archimago: big magics to copy" so the banish has something worth copying.',
    avatars: ['Archimago'],
    cards: { 'Common Sense': 3, 'Landmass': 3, 'Gift of the Wolf': 3, 'Bury': 2, 'Border Militia': 2, 'Divine Healing': 2, 'Dispel': 1, 'Tithe': 1 },
  },
  {
    id: 'archimago-payoff', name: 'Archimago: big magics to copy', icon: '🌋', group: 'Avatar',
    summary: 'Expensive magics that Archimago copies for free once they are in the cemetery.',
    notes: 'Earthquake (+5.4) and Craterize (+4.0) are in every Archimago list, Major Explosion and Cave-In in 90%, Poison Nova in all of them. Cast one the slow way, then copy it again and again with cheap magics as the banish fuel.',
    avatars: ['Archimago'],
    cards: { 'Earthquake': 2, 'Craterize': 2, 'Major Explosion': 2, 'Poison Nova': 2, 'Cave-In': 2 },
  },
  {
    id: 'necromancer-core', name: 'Necromancer: Fire staples', icon: '💀', group: 'Avatar',
    summary: 'The artifacts and Fire spells most of the 34 Necromancer tournament lists share.',
    notes: 'Toolbox (91%), Ring of Morrigan (79%), Torshammar Trinket (68%), Colicky Dragonettes and Morgana le Fay (59%), Gift of the Serpent, Infiltrate, Blaze of Glory and Jihad. Add "Fire Charge rush" for the attackers; Necromancer\'s Skeletons fill the board around them.',
    avatars: ['Necromancer'],
    cards: { 'Toolbox': 3, 'Ring of Morrigan': 1, 'Torshammar Trinket': 2, 'Colicky Dragonettes': 3, 'Morgana le Fay': 1, 'Gift of the Serpent': 2, 'Infiltrate': 2, 'Blaze of Glory': 1, 'Jihad': 1 },
  },
  {
    id: 'interrogator-core', name: 'Interrogator: Air/Fire strikers', icon: '❓', group: 'Avatar',
    summary: 'Units and tricks that get an ally onto the enemy Avatar, so Interrogator draws a spell or they pay 3 life.',
    notes: 'Every Interrogator tournament list plays Sturmgeist, Toolbox and Morgana le Fay; most add Grapple Shot and Whirling Blades to drag or slide an ally into the Avatar. Add "Fire Charge rush" or "Fire splash" for the attackers and "North–South edge crossers" to reach the back line.',
    avatars: ['Interrogator'],
    cards: { 'Sturmgeist': 2, 'Toolbox': 2, 'Morgana le Fay': 1, 'Grapple Shot': 3, 'Whirling Blades': 2, 'Gyre Hippogriffs': 3, 'Sir Lamorak': 1 },
  },
  {
    id: 'imposter-masks', name: 'Imposter: masks for the collection', icon: '🎭', group: 'Avatar',
    summary: 'The Avatars Imposter can banish from the collection to wear as a mask.',
    notes: 'The two Imposter tournament lists in the picker keep nine of these ten in the collection (one has Avatar of Air instead of Flamecaller). Sorcerer and Witch pay off once your Avatar stops playing sites, Interrogator with allies that reach the enemy Avatar, Ironclad when you are under attack, Archimago and Deathspeaker with the right cards in the cemetery.',
    avatars: ['Imposter'],
    cards: {},
    collection: { 'Sorcerer': 1, 'Witch': 1, 'Interrogator': 1, 'Ironclad': 1, 'Archimago': 1, 'Deathspeaker': 1, 'Flamecaller': 1, 'Enchantress': 1, 'Avatar of Earth': 1, 'Pathfinder': 1 },
  },
  {
    id: 'imposter-core', name: 'Imposter: Fire staples', icon: '🃏', group: 'Avatar',
    summary: 'The Fire cards most of the 22 Imposter tournament lists share.',
    notes: 'Ring of Morrigan (91%), Poison Nova and Morgana le Fay (77%), Vile Imp (73%), Balor of the Evil Eye, The Great Famine, Colicky Dragonettes, Gift of the Serpent, Quarrelsome Kobolds (64%) and Ruby Core. Earth/Fire Imposter adds "Earth midrange core".',
    avatars: ['Imposter'],
    cards: { 'Ring of Morrigan': 1, 'Poison Nova': 2, 'Morgana le Fay': 1, 'Vile Imp': 3, 'Balor of the Evil Eye': 1, 'The Great Famine': 1, 'Colicky Dragonettes': 3, 'Gift of the Serpent': 2, 'Quarrelsome Kobolds': 3, 'Ruby Core': 1 },
  },
  {
    id: 'avatar-of-air-core', name: 'Avatar of Air: tricks and artifacts', icon: '🌪️', group: 'Avatar',
    summary: 'The spells and artifacts every Avatar of Air list plays around its fliers.',
    notes: 'Grapple Shot, Whirling Blades, Sturmgeist and Toolbox are in all 17 Avatar of Air tournament lists, Rolling Boulder in 94%, Ring of Morrigan in 88%, Highland Princess in 82% (she fetches a 1-cost artifact). Pair with "Air evasion" and "Air ranged".',
    avatars: ['Avatar of Air'],
    cards: { 'Grapple Shot': 3, 'Whirling Blades': 2, 'Sturmgeist': 2, 'Toolbox': 3, 'Rolling Boulder': 2, 'Ring of Morrigan': 1, 'Highland Princess': 1, 'Blink': 2 },
  },
  {
    id: 'deathspeaker-core', name: 'Deathspeaker: minions worth copying', icon: '⚰️', group: 'Avatar',
    summary: 'Big minions for Deathspeaker to banish from the cemetery and cast again, free on Death\'s Door.',
    notes: 'From the five Deathspeaker tournament lists (Earth/Fire): Death Dealer, Archangel Michael, Balor of the Evil Eye and The Inquisition in all five, Atlas Wanderers and Courtesan Thaïs in four. Angry Mob kills an adjacent Unique or Elite when it arrives; Cemetery Rats are cheap fodder.',
    avatars: ['Deathspeaker'],
    cards: { 'Death Dealer': 1, 'Archangel Michael': 1, 'Balor of the Evil Eye': 1, 'The Inquisition': 1, 'Courtesan Thaïs': 1, 'Atlas Wanderers': 1, 'Angry Mob': 2, 'Cemetery Rats': 2 },
  },

  // ── Removal & answers ─────────────────────────────────────────────────────────────────────────────────
  {
    id: 'air-lightning', name: 'Air removal: lightning', icon: '⚡', group: 'Removal & answers',
    summary: 'Air damage spells for one target or a chain of them.',
    notes: 'Lightning Bolt (3 damage to a random unit at a location), Chain Lightning (2 damage, more targets for 2 mana each), Arc Lightning (4 damage nearby), Magic Missiles (in 17 tournament lists) and Chaos Twister (+2.8, an Elite).',
    cards: { 'Lightning Bolt': 3, 'Chain Lightning': 2, 'Arc Lightning': 2, 'Magic Missiles': 2, 'Chaos Twister': 1 },
  },
  {
    id: 'fire-burn', name: 'Fire removal: burn', icon: '☄️', group: 'Removal & answers',
    summary: 'Fire damage, from 1-damage pings to wiping a whole area.',
    notes: 'Firebolts (in 58 tournament lists), Heat Ray (piercing), Minor Explosion (3 to everything at a location), Poison Nova (Lethal 1 to every nearby minion), Fireball and Major Explosion for the late game.',
    cards: { 'Firebolts': 3, 'Heat Ray': 2, 'Minor Explosion': 2, 'Poison Nova': 1, 'Fireball': 1, 'Major Explosion': 1 },
  },
  {
    id: 'earth-answers', name: 'Earth removal: bury and quake', icon: '⛏️', group: 'Removal & answers',
    summary: 'Earth answers that burrow, rearrange or destroy instead of dealing damage.',
    notes: 'Bury burrows a minion or artifact; Cave-In burrows everything on a land site; Earthquake (+5.4) rearranges a 2x2 area and burrows what is on it; Smite can be cast by any ally; Craterize (+4.0) destroys a site and damages everything around it.',
    cards: { 'Bury': 2, 'Cave-In': 2, 'Earthquake': 2, 'Smite': 1, 'Craterize': 1 },
  },
  {
    id: 'water-answers', name: 'Water removal: transform and steal', icon: '🐸', group: 'Removal & answers',
    summary: 'Water answers that turn a threat into a Frog, steal it, or drown it.',
    notes: 'Pollimorph (in 76% of Water lists), Mesmerism (66%, takes control of a nearby minion), Swap (78%) and Drown (submerges a minion or artifact).',
    cards: { 'Pollimorph': 2, 'Mesmerism': 1, 'Swap': 2, 'Drown': 2 },
  },
  {
    id: 'artifact-answers', name: 'Answers to artifacts, auras and sites', icon: '🧹', group: 'Removal & answers',
    summary: 'Clear Court of Equity, The Rack, Sphere of Animosity and other auras, artifacts and nasty sites.',
    notes: 'Sinkhole destroys a nearby site (Court of Equity among them) and needs no threshold. Disenchant (Air) and Dispel (Earth) destroy every aura and artifact at a location up to two steps away: keep the one your colours can cast.',
    cards: { 'Sinkhole': 2, 'Disenchant': 2, 'Dispel': 2 },
  },

  // ── Card flow ─────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'earth-flow', name: 'Earth ramp and draw', icon: '🌱', group: 'Card flow',
    summary: 'Cheap Earth cards that draw sites and spells so you deploy two threats a turn.',
    notes: 'Landmass (+3.4) and Common Sense (+3.8) are among the best-rated cards in the field; Kettletop Leprechaun draws a site when it dies; Land Surveyor (+3.0) draws a site when it arrives; Gift of the Wolf pumps and draws.',
    cards: { 'Landmass': 3, 'Common Sense': 3, 'Kettletop Leprechaun': 4, 'Land Surveyor': 3, 'Gift of the Wolf': 2 },
  },
  {
    id: 'cores-and-tools', name: 'Colourless artifacts', icon: '🧰', group: 'Card flow',
    summary: 'The artifacts almost every deck can use: Toolbox, Ring of Morrigan, Torshammar Trinket.',
    notes: 'Toolbox is in 133 of 204 tournament lists (sacrifice it to cast an Ordinary spell from your collection: see the Toolbox kits under Collection), Ring of Morrigan in 138 (+3.8), Torshammar Trinket in 97 (+1 power, back to hand each turn).',
    cards: { 'Toolbox': 2, 'Ring of Morrigan': 1, 'Torshammar Trinket': 2 },
  },

  // ── Sites ─────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'air-sites', name: 'Air sites', icon: '🗼', group: 'Sites',
    summary: 'The towers (one free mana each) and the best Air sites.',
    notes: 'Lone, Dark and Gothic Tower each give one extra mana the turn you play the first one (in 82-84% of Air lists); Wuthering Heights flies a minion to a nearby site once a turn (76%); Mountain Peaks give two Air; Cloud City flies to a nearby void.',
    cards: { 'Lone Tower': 1, 'Dark Tower': 1, 'Gothic Tower': 1, 'Wuthering Heights': 2, 'Mountain Peaks': 3, 'Cloud City': 1 },
  },
  {
    id: 'water-sites', name: 'Water sites', icon: '🌉', group: 'Sites',
    summary: 'The Water sites tournament lists play most.',
    notes: 'River Rapids (84% of Water lists), Troll Bridge (81%, strikes a lone enemy that enters unless they discard), Floodplain, Thin Ice and Innsmouth Dock (lures an adjacent minion onto it).',
    cards: { 'Troll Bridge': 3, 'River Rapids': 2, 'Floodplain': 2, 'Thin Ice': 2, 'Innsmouth Dock': 1 },
  },
  {
    id: 'fire-sites', name: 'Fire sites', icon: '🏜️', group: 'Sites',
    summary: 'Fire sites, including the deserts that ping minions when they arrive.',
    notes: 'Active Volcano gives two Fire; Red Desert (+1.5) and Arid Desert deal 1 damage to each minion on a nearby site when played; Vesuvius and Fields of Camlann are board wipes on a site (Fields kills all but one minion per player).',
    cards: { 'Active Volcano': 3, 'Red Desert': 3, 'Arid Desert': 2, 'Vesuvius': 1, 'Fields of Camlann': 1 },
  },
  {
    id: 'earth-sites', name: 'Earth sites', icon: '⛰️', group: 'Sites',
    summary: 'The Earth sites with the best Play Sorcery Online numbers.',
    notes: 'Gnome Hollows (+4.5: units with 3 or more power can\'t enter), Fertile Earth (+3.0, two Earth), Pebbled Paths (+2.2: minions on nearby sites lose Charge, good against Fire rush), Pillar of Zeiros and Mount Ussar Sanctuary.',
    cards: { 'Gnome Hollows': 3, 'Fertile Earth': 3, 'Pebbled Paths': 3, 'Pillar of Zeiros': 1, 'Mount Ussar Sanctuary': 1 },
  },
  {
    id: 'dual-air-water-fire', name: 'Dual sites: Air, Water, Fire', icon: '🌈', group: 'Sites',
    summary: 'The three dual sites that join Air, Water and Fire, for a two- or three-colour deck.',
    notes: 'Lighthouse (Air/Water), Ruins (Air/Fire), Oasis (Fire/Water). Remove the one whose pair you don\'t play.',
    cards: { 'Lighthouse': 3, 'Ruins': 3, 'Oasis': 3 },
  },
  {
    id: 'dual-earth', name: 'Dual sites: with Earth', icon: '🌾', group: 'Sites',
    summary: 'The dual sites that pair Earth with another element.',
    notes: 'Steppe (Earth/Fire, in 70% of Earth lists), Windmill (Air/Earth), Aqueduct (Earth/Water). Remove the ones whose pair you don\'t play.',
    cards: { 'Steppe': 3, 'Windmill': 3, 'Aqueduct': 3 },
  },
  {
    id: 'utility-sites', name: 'Colourless utility sites', icon: '🪞', group: 'Sites',
    summary: 'Sites any deck can play: copy a site, or destroy one.',
    notes: 'Mirror Realm copies a nearby site (in 103 tournament lists); Sinkhole destroys a nearby site (90 lists); Valley of Delight provides whichever element you choose.',
    cards: { 'Mirror Realm': 1, 'Sinkhole': 2, 'Valley of Delight': 1 },
  },

  // ── Collection ────────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'toolbox-air', name: 'Toolbox kit: Air', icon: '🧰', group: 'Collection',
    summary: 'Ordinary Air spells for Toolbox to fetch from the collection.',
    notes: 'Toolbox lets its bearer cast an Ordinary spell from your collection: answers and tricks you need once a game. Zap!, Lightning Bolt and Arc Lightning kill things, Blink and Displace move them, Disenchant clears artifacts and auras.',
    cards: {},
    collection: { 'Zap!': 1, 'Lightning Bolt': 1, 'Arc Lightning': 1, 'Blink': 1, 'Displace': 1, 'Disenchant': 1 },
  },
  {
    id: 'toolbox-fire', name: 'Toolbox kit: Fire', icon: '🧰', group: 'Collection',
    summary: 'Ordinary Fire spells for Toolbox to fetch from the collection.',
    notes: 'Firebolts, Heat Ray and Minor Explosion for damage, Joust! to swap places with an enemy and fight it, Mad Dash to draw and move.',
    cards: {},
    collection: { 'Firebolts': 1, 'Heat Ray': 1, 'Minor Explosion': 1, 'Joust!': 1, 'Mad Dash': 1 },
  },
  {
    id: 'toolbox-water-earth', name: 'Toolbox kit: Water and Earth', icon: '🧰', group: 'Collection',
    summary: 'Ordinary Water and Earth spells for Toolbox to fetch from the collection.',
    notes: 'Riptide and Drown move or sink a threat, Return to Nature refills your deck and draws; Bury and Dispel are Earth\'s answers, Common Sense fetches any Ordinary card.',
    cards: {},
    collection: { 'Riptide': 1, 'Drown': 1, 'Return to Nature': 1, 'Bury': 1, 'Dispel': 1, 'Common Sense': 1 },
  },
]

export const findPackage = (id: string): CardPackage | undefined => CARD_PACKAGES.find((p) => p.id === id)

const thresholdsOf = (name: string): Partial<Record<Element, number>> => (findCard(name)?.thresholds ?? {}) as Partial<Record<Element, number>>

/** The elements a package's cards need, each with the highest threshold any of them asks for. */
export function packageElements(pkg: CardPackage): Partial<Record<Element, number>> {
  const out: Partial<Record<Element, number>> = {}
  for (const name of [...Object.keys(pkg.cards), ...Object.keys(pkg.collection ?? {})]) {
    const def = findCard(name)
    if (!def || def.type === 'Site' || def.type === 'Avatar') continue
    for (const e of ELEMENTS) { const v = thresholdsOf(name)[e] ?? 0; if (v > (out[e] ?? 0)) out[e] = v }
  }
  return out
}

/** The elements a deck already plays: any spell in its spellbook that needs that element. */
export function deckElements(deck: DeckList): Set<Element> {
  const out = new Set<Element>()
  for (const name of Object.keys(deck.spellbook)) {
    const def = findCard(name)
    if (!def || def.type === 'Site') continue
    for (const e of ELEMENTS) if ((thresholdsOf(name)[e] ?? 0) > 0) out.add(e)
  }
  return out
}

/** Average Play Sorcery Online impact of a package's spells (win rate when drawn minus when not, in points), weighted by copies. */
export function packageImpact(pkg: CardPackage): number {
  let sum = 0, n = 0
  for (const [name, q] of Object.entries(pkg.cards)) { sum += cardImpact(name) * q; n += q }
  return n ? Math.round((sum / n) * 10) / 10 : 0
}

/** How well a package suits a deck: built for its avatar, uses only elements it already plays, or brings new ones. */
export function packageFit(pkg: CardPackage, deck: DeckList): { forAvatar: boolean; newElements: Element[] } {
  const have = deckElements(deck)
  const need = Object.keys(packageElements(pkg)) as Element[]
  return { forAvatar: !!deck.avatar && !!pkg.avatars?.includes(deck.avatar), newElements: have.size ? need.filter((e) => !have.has(e)) : [] }
}

export interface PackageChange { name: string; zone: 'spellbook' | 'atlas' | 'collection'; from: number; to: number; wanted: number }

/** What adding `pkg` to `deck` would do, card by card: each card goes up to the package's count, capped at its
 *  copy limit (and at one for a site when the avatar's atlas can't hold duplicates); a higher count you already
 *  have is kept. Cards already at the package's count are left out. */
export function packageChanges(deck: DeckList, pkg: CardPackage): PackageChange[] {
  const sitesInSpellbook = !!getScript(deck.avatar)?.sitesInSpellbook
  const out: PackageChange[] = []
  for (const [name, wanted] of Object.entries(pkg.cards)) {
    const def = findCard(name)
    if (!def) continue
    const zone = def.type === 'Site' && !sitesInSpellbook ? 'atlas' : 'spellbook'
    const from = deck[zone][name] ?? 0
    const to = Math.max(from, Math.min(wanted, deckCopyLimit(deck.avatar, name, zone)))
    if (to !== from || from < wanted) out.push({ name, zone, from, to, wanted })
  }
  for (const [name, wanted] of Object.entries(pkg.collection ?? {})) {
    if (!findCard(name)) continue
    const from = deck.collection?.[name] ?? 0
    const to = Math.max(from, wanted)
    if (to !== from) out.push({ name, zone: 'collection', from, to, wanted })
  }
  return out
}

/** `deck` with `pkg` added (see packageChanges). Returns a new deck; the original is not changed. */
export function applyPackage(deck: DeckList, pkg: CardPackage): DeckList {
  const next: DeckList = { ...deck, spellbook: { ...deck.spellbook }, atlas: { ...deck.atlas }, collection: { ...(deck.collection ?? {}) } }
  for (const c of packageChanges(deck, pkg)) if (c.to > c.from) next[c.zone]![c.name] = c.to
  if (!Object.keys(next.collection!).length && !deck.collection) delete next.collection
  return next
}
