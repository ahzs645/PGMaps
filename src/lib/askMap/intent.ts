import { findRegion } from './regions'
import type { AskMemory, LayerId, ParksPlan, Plan } from './types'

/**
 * The built-in reader of questions: rules, not a language model. It knows the shapes of question the tools can answer
 * and what a follow-up refers to, and returns `none` for the rest rather than guessing. Anything else that can return a
 * `Plan` can take its place.
 */
const LAYER_WORDS: [LayerId, RegExp][] = [
  ['conditions', /\b(road|driving|winter) conditions?\b|\b(snow|ice|icy|slippery)\b/],
  ['construction', /\bconstruction\b|\broad ?works?\b|\blane closures?\b/],
  ['fires', /\b(wild|forest )?fires?\b/],
]

/** What people call a kind of place, and the word OpenStreetMap's search takes for it. */
export const PLACE_CATEGORIES: { id: string; plural: string; words: RegExp }[] = [
  {
    id: 'hotel',
    plural: 'places to stay',
    words: /\b(places? to (stay|sleep)|hotels?|motels?|lodging|somewhere to stay)\b/,
  },
  { id: 'camp site', plural: 'campgrounds', words: /\b(camp ?(sites?|grounds?)|places? to camp|camping)\b/ },
  { id: 'fuel', plural: 'gas stations', words: /\b(gas|petrol|fuel) stations?\b|\bplaces? to (fill up|get gas)\b/ },
  { id: 'charging station', plural: 'EV chargers', words: /\b(ev |car )?charg(ers?|ing( stations?)?)\b/ },
  { id: 'cafe', plural: 'cafés', words: /\bcaf[eé]s?\b|\bcoffee( shops?)?\b/ },
  { id: 'restaurant', plural: 'restaurants', words: /\brestaurants?\b|\bplaces? to eat\b|\bfood\b/ },
  { id: 'supermarket', plural: 'grocery stores', words: /\b(grocer(y|ies)( stores?)?|supermarkets?)\b/ },
  { id: 'hospital', plural: 'hospitals', words: /\bhospitals?\b/ },
  { id: 'pharmacy', plural: 'pharmacies', words: /\bpharmac(y|ies)\b|\bdrug ?stores?\b/ },
  { id: 'library', plural: 'libraries', words: /\blibrar(y|ies)\b/ },
  { id: 'museum', plural: 'museums', words: /\bmuseums?\b/ },
  { id: 'school', plural: 'schools', words: /\bschools?\b/ },
]

const GAPS: [string, RegExp][] = [
  ['gas prices', /\b(gas|fuel|petrol) (price|cost)s?\b|\bprice of (gas|fuel)\b/],
  ['tolls', /\btolls?\b/],
  ['live traffic', /\btraffic\b/],
  ['the weather', /\bweather\b|\bforecast\b/],
]

const ALONG = /\b(along|on) (the|this|that|my|our) (way|route|road|drive|trip)\b|\ben route\b/

/** A place name as typed, without the words around it. */
function place(text: string | undefined): string {
  return (text ?? '')
    .replace(/\b(by car|by road|driving|please|if i (drive|drove|went|go))\b.*$/i, '')
    .replace(/^(the city of|the town of|downtown|central|the)\s+/i, '')
    .replace(/\s+(right now|now|today|tonight|currently|at the moment|this week(end)?)\W*$/i, '')
    .replace(/[\s,?.!]+$/g, '')
    .trim()
}

/** "from A to B", "between A and B", "B from A", or a bare "A to B". */
function endpoints(text: string): [string, string] | null {
  const tail = String.raw`(?=\s+(?:via|through|by way of|vs\.?|versus|as the crow|in a straight|going|if i)\b|$)`
  const patterns: [RegExp, boolean][] = [
    [new RegExp(String.raw`\bfrom\s+(.+?)\s+to\s+(.+?)${tail}`, 'i'), false],
    [new RegExp(String.raw`\bbetween\s+(.+?)\s+and\s+(.+?)${tail}`, 'i'), false],
    [
      new RegExp(
        String.raw`\bhow (?:far|long) (?:is|away is)(?: it to| the drive to)?\s+(.+?)\s+from\s+(.+?)${tail}`,
        'i',
      ),
      true,
    ],
    [
      new RegExp(
        String.raw`^(?!(?:take|go|fly|zoom|show|find|where|what|how|is|are|any|close|next|places?)\b)(?:drive |route |directions? |driving )?(?:from )?(.+?)\s+to\s+(.+?)${tail}`,
        'i',
      ),
      false,
    ],
  ]
  for (const [pattern, swapped] of patterns) {
    const found = pattern.exec(text)
    if (!found) continue
    const [a, b] = [place(found[1]), place(found[2])]
    if (a && b) return swapped ? [b, a] : [a, b]
  }
  return null
}

/** The place after "near", "around", "in" or "at". */
function nearPlace(text: string): string | undefined {
  const found = /\b(?:near|around|close to|next to|by|in|at)\s+(?:to\s+)?(.+)$/i.exec(text)
  const downtown = /^(downtown|central)\s/i.test(found?.[1] ?? '') ? 'downtown ' : ''
  const name = place(found?.[1])
  return name && !/^(here|me|this|there|(the |this )?(map|view|area|moment))$/i.test(name) ? downtown + name : undefined
}

function readParks(text: string, lower: string, memory: AskMemory): Plan {
  const level: ParksPlan['level'] = /\bnational\b/.test(lower) ? 'national' : 'provincial'
  if (ALONG.test(lower)) return { tool: 'find_parks', level, alongRoute: true }
  const region = findRegion(text)
  // "near Prince George, BC" names a province but means the town.
  if (region && !/\b(near|around|close to)\b/.test(lower)) return { tool: 'find_parks', level, region: region.id }
  const near = nearPlace(text)
  if (near) return { tool: 'find_parks', level, near }
  return memory.route
    ? { tool: 'find_parks', level, alongRoute: true }
    : { tool: 'find_parks', level, region: 'CANADA' }
}

export function planQuestion(question: string, memory: AskMemory = {}): Plan {
  const text = question
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[?!.]+$/, '')
  const lower = text.toLowerCase().replace(/’/g, "'")
  if (!text) return { tool: 'none' }
  if (/^(please )?(clear|reset|wipe)\b/.test(lower)) return { tool: 'clear_annotations' }

  const gap = GAPS.find(([, words]) => words.test(lower))
  if (gap) return { tool: 'none', about: gap[0] }

  const layer = LAYER_WORDS.find(([, words]) => words.test(lower))?.[0]
  if (layer) {
    if (/\b(turn|switch|take)\b.*\boff\b|\b(hide|remove)\b/.test(lower)) return { tool: 'set_layer', layer, on: false }
    if (/\b(turn|switch)\b.*\bon\b|\badd\b|\blayer\b/.test(lower)) return { tool: 'set_layer', layer, on: true }
    if (ALONG.test(lower)) return { tool: 'read_layer', layer }
    if (findRegion(text) && !/\b(near|around|close to)\b/.test(lower))
      return { tool: 'read_layer', layer, everywhere: true }
    const near = nearPlace(text)
    return near ? { tool: 'read_layer', layer, near } : { tool: 'read_layer', layer }
  }

  const ends = endpoints(text)
  if (/\b(as the )?crow( flies|'s)?\b|\bstraight[- ]line\b|\bin a straight\b/.test(lower))
    return ends ? { tool: 'straight_line', from: ends[0], to: ends[1] } : { tool: 'straight_line' }

  const via = place(
    /\b(?:through|via|by way of)\s+(.+?)(?=\s+(?:vs\.?|versus|compared|instead|rather|or)\b|$)/i.exec(text)?.[1],
  )
  if (via)
    return ends ? { tool: 'measure_drive', from: ends[0], to: ends[1], via: [via] } : { tool: 'compare_via', via }

  if (/\bparks?\b/.test(lower)) return readParks(text, lower, memory)

  const category = PLACE_CATEGORIES.find(({ words }) => words.test(lower))
  if (category) return { tool: 'find_places', category: category.id, near: nearPlace(text) }

  if (ends) return { tool: 'measure_drive', from: ends[0], to: ends[1] }

  const again = place(/^(?:and|(?:what|how) about)(?: (?:in|near|around|for))?\s+(.+)$/i.exec(text)?.[1])
  if (again) {
    const region = findRegion(again)
    if (memory.parks && region) return { tool: 'find_parks', level: memory.parks.level, region: region.id }
    if (memory.places) return { tool: 'find_places', category: memory.places.category, near: again }
    if (memory.route) return { tool: 'measure_drive', from: memory.route.legs[0].from.label, to: again }
  }

  const shown = place(
    /^(?:where(?:'s| is| are)|show(?: me)?|find|go to|take me to|zoom to|fly to|what about)\s+(.+)$/i.exec(text)?.[1],
  )
  return shown ? { tool: 'show_place', place: shown } : { tool: 'none' }
}
