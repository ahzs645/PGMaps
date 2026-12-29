/**
 * Which named unit each stretch of a log belongs to: the loose deposits by what they are made of, and rock by the
 * formations the Province has mapped round the hole. Each match says how sure it is and why. Free of DOM access. The
 * rules are in docs/drillhole-explorer.md ("Matching logs to formations").
 */
import type { MappedUnit } from './mapped'
import type { HoleData, Interval } from './sites'

export type Confidence = 'high' | 'medium' | 'low'

export interface Match {
  /** The unit's name; the log's own words are kept beside it, never replaced. */
  name: string
  side: 'loose' | 'rock'
  confidence: Confidence
  why: string
}

/** A unit of the dictionary: one name on the geological map near the holes, whatever number of outlines it has. */
export interface Unit {
  /** The map's own words for it. */
  key: string
  name: string
  /** Words that name it in a log, in lower case. */
  words: string[]
  families: ReadonlySet<Family>
  /** Millions of years: its oldest and youngest. NaN where the map gives none. */
  oldest: number
  youngest: number
  intrusive: boolean
}

const FAMILIES = {
  conglomerate: /conglomerate|\bcongl?\b|\bcgl/,
  sandstone: /sand ?stone|\bss\b|\bsst\b|arenite|greywacke|graywacke|\bwacke|arkose|\bgrit|coarse clastic/,
  mudstone: /silt ?stone|\bsltst?\b|mud ?stone|clay ?stone|shale|\bsh\b|argillite|argillaceous|fine clastic/,
  coal: /\bcoal|carbonaceous|\bseam\b/,
  limestone: /limestone|dolom|dolost|carbonate|marble|calcareous|\blst\b|\bmrbl/,
  metasediment: /phyllite|schist|slate|quartzite|gneiss|pelite|psammite|meta-?sed/,
  granitic: /grani|granod|diorit|monzo|syenit|tonalit|aplit|pegmat|porphyr|intrusi|stock|pluton/,
  mafic: /gabbro|serpentin|ultramafic|peridot|pyroxenit|amphibolite|green ?stone/,
  volcanic: /basalt|andesit|dacit|rhyolit|volcan|\btuff|lava|pillow|agglomerate|trachy|lapilli/,
} as const
type Family = keyof typeof FAMILIES
const FAMILY_NAMES = Object.keys(FAMILIES) as Family[]
const INTRUSIVE: readonly Family[] = ['granitic']

/** What a map's broad words take in: "undivided sedimentary rocks" could be any of them. */
const BROAD: [RegExp, readonly Family[]][] = [
  [/undivided sedimentary/, ['conglomerate', 'sandstone', 'mudstone']],
  [/undivided volcanic/, ['volcanic']],
  [/undivided metamorphic/, ['metasediment']],
  // Loggers often call a lightly altered sandstone or mudstone by its old name.
  [FAMILIES.metasediment, ['sandstone', 'mudstone']],
]

const familiesOf = (text: string) => FAMILY_NAMES.filter((family) => FAMILIES[family].test(text))

/** The first to fit wins, so the words that name a deposit come before those that only describe its grains. */
const DEPOSITS: { name: string; means: RegExp; confidence: Confidence; why: string }[] = [
  {
    name: 'Fill',
    means: /\bfill\b|made ground|waste (rock|dump)|tailings/,
    confidence: 'high',
    why: 'named in the log',
  },
  {
    name: 'Topsoil and peat',
    means: /top ?soil|organic|\bpeat|muskeg|\bhumus|^\W*soil\W*$|\bloam/,
    confidence: 'high',
    why: 'named in the log',
  },
  { name: 'Till', means: /\btills?\b|hard ?pan|diamict|boulder clay/, confidence: 'high', why: 'named in the log' },
  {
    name: 'Lake clay and silt',
    means: /glacio-?lacustrine|lacustrine|varve/,
    confidence: 'high',
    why: 'named in the log',
  },
  {
    name: 'Sand and gravel',
    means: /alluvi|fluvi|outwash|\besker/,
    confidence: 'high',
    why: 'named in the log',
  },
  { name: 'Slope debris', means: /colluvi|talus|\bscree\b|slide debris/, confidence: 'high', why: 'named in the log' },
  {
    name: 'Till',
    // Stones in clay are most often till here, but a driller's few words cannot rule out anything else.
    means: /clay.*(gravel|stone|boulder|cobble|rock)|(gravel|stone|boulder|cobble)\w*.*clay/,
    confidence: 'low',
    why: 'clay with stones, most often till',
  },
  {
    name: 'Lake clay and silt',
    means: /\bclay|\bsilt(?! ?stone)/,
    confidence: 'medium',
    why: 'clay or silt without stones',
  },
  {
    name: 'Sand and gravel',
    means: /gravel|\bsand(?! ?stone)|cobble|boulder|pebbles/,
    confidence: 'medium',
    why: 'sand or gravel without clay',
  },
]

const COVER = 0
/** Faults and veins cut across units, and dykes too. */
const CUTTING: readonly number[] = [6, 7]
const DYKE = /\b(dyke|dike|sill|vein|fault|gouge|shear|hydrothermal|cavity|void)s?\b/
/** Said of a stretch that names no material. */
const SILENT = /^\W*$|lost|no (core|recovery|sample|return|log)|not logged|missing|unknown|unresolved|end of hole/
const ROCK_WORD = /\b(bed ?rock|rock)\b/

const clean = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')
const PLAIN =
  /\b(group|formation|formations|complex|suite|assemblage|succession|member|upper|lower|middle|division|unit|volcanics?|plutonic|metamorphic|and|the|to|of|undifferentiated)\b/g

/** The package's rock group for a driller's words. */
export function groupOf(words: string): number {
  const text = clean(words)
  const has = (...them: Family[]) => them.some((family) => FAMILIES[family].test(text))
  if (has('metasediment')) return 5
  if (has('granitic', 'mafic')) return 4
  if (has('volcanic')) return 3
  if (has('conglomerate', 'sandstone', 'mudstone', 'coal', 'limestone')) return 2
  return DEPOSITS.some(({ means }) => means.test(text)) || /overburden|casing|\bdirt\b/.test(text) ? COVER : 1
}

const isNamed = (name: string) => !/^unnamed/i.test(name)
const unitKey = ({ name, rock }: Pick<MappedUnit, 'name' | 'rock'>) => (isNamed(name) ? name : `${name} ${rock}`)
/** The dictionary's entry for a unit found on the map. */
export const entryOf = (units: readonly Unit[], mapped: MappedUnit | null) =>
  mapped && (units.find(({ key }) => key === unitKey(mapped)) ?? null)

/** The units mapped near the holes, by name. */
export function dictionaryOf(mapped: readonly MappedUnit[]): Unit[] {
  const units = new Map<string, Unit>()
  for (const { name, rock, about, oldest, youngest } of mapped) {
    // "Bullhead Group - Gething Formation": the narrower part is what a log would call it.
    const narrow = name.split(' - ').at(-1)?.trim() ?? ''
    if (!narrow) continue
    const named = isNamed(name)
    const text = clean(`${rock} ${about}`)
    const families = new Set([...familiesOf(text), ...BROAD.flatMap(([broad, them]) => (broad.test(text) ? them : []))])
    const key = unitKey({ name, rock })
    const known = units.get(key)
    if (known) {
      known.families = new Set([...known.families, ...families])
      continue
    }
    const word = clean(narrow)
      .replace(PLAIN, ' ')
      .replace(/[^a-z' ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    units.set(key, {
      key,
      name: !named
        ? `Unnamed ${rock}`
        : narrow === name
          ? name
          : narrow.match(/division|unit|member|phase/i)
            ? name.replace(' - ', ', ')
            : narrow,
      words: named && word.length >= 4 && !familiesOf(word).length ? [word] : [],
      families,
      oldest,
      youngest,
      intrusive: INTRUSIVE.some((family) => FAMILIES[family].test(clean(rock))),
    })
  }
  return [...units.values()]
}

/** Matches one stretch. `at` is the unit mapped where the hole starts. */
export function matchOf(
  { unit, group }: Pick<Interval, 'unit' | 'group'>,
  at: Unit | null,
  units: readonly Unit[],
): Match | null {
  const text = clean(unit)
  if (SILENT.test(text)) return null
  const said = units.filter(({ words }) => words.some((word) => new RegExp(`\\b${word}\\b`).test(text)))
  if (said.length === 1) return { name: said[0].name, side: 'rock', confidence: 'high', why: 'named in the log' }
  const families = familiesOf(text)
  const rock = families.length > 0 || (group !== COVER && ROCK_WORD.test(text))
  if (!rock || group === COVER) {
    const deposit = DEPOSITS.find(({ means }) => means.test(text))
    if (deposit) return { name: deposit.name, side: 'loose', confidence: deposit.confidence, why: deposit.why }
  }
  if (group === COVER || !at) return null
  // A dyke in sandstone is no part of the sandstone's formation, but a granite is its own unit.
  if (DYKE.test(text) || (CUTTING.includes(group) && !families.length)) return null
  const fits = (candidate: Unit) => families.some((family) => candidate.families.has(family))
  if (!families.length)
    return { name: at.name, side: 'rock', confidence: 'low', why: 'mapped at the hole; the log gives no rock type' }
  if (fits(at))
    return { name: at.name, side: 'rock', confidence: 'medium', why: 'mapped at the hole, and the rock fits' }
  // Going down, the next unit is an older one. With several that fit, nothing says which.
  const granite = families.some((family) => INTRUSIVE.includes(family))
  const under = units.filter(
    (candidate) =>
      candidate !== at &&
      fits(candidate) &&
      (granite ? candidate.intrusive : !candidate.intrusive && candidate.youngest >= at.oldest),
  )
  if (under.length === 1)
    return {
      name: under[0].name,
      side: 'rock',
      confidence: 'low',
      why: granite ? 'the one intrusion mapped nearby' : 'the one older unit nearby whose rock fits',
    }
  return null
}

/** Every stretch of a log with its match, in the log's order. */
export const matchLog = (log: readonly Interval[], at: Unit | null, units: readonly Unit[]) =>
  log.map((interval) => matchOf(interval, at, units))

/**
 * A hole with its log told as units, for the layers. What found no match keeps no name, so it joins nothing. Sand, clay
 * and till come again and again down a hole, so of each only the thickest stretch is kept: the main one.
 */
export function toldAsUnits<Hole extends HoleData>(hole: Hole, matches: readonly (Match | null)[]): Hole {
  const runs = new Map<string, { rows: number[]; thick: number }[]>()
  hole.log.forEach(({ from, to }, index) => {
    const match = matches[index]
    if (match?.side !== 'loose') return
    const so = runs.get(match.name) ?? []
    runs.set(match.name, so)
    if (so.at(-1)?.rows.at(-1) === index - 1) {
      so.at(-1)!.rows.push(index)
      so.at(-1)!.thick += to - from
    } else so.push({ rows: [index], thick: to - from })
  })
  const main = new Set(
    [...runs.values()].flatMap((so) => so.reduce((most, run) => (run.thick > most.thick ? run : most)).rows),
  )
  return {
    ...hole,
    log: hole.log.map((interval, index) => {
      const match = matches[index]
      const group = match?.side === 'loose' ? COVER : interval.group
      return match && (match.side === 'rock' || main.has(index))
        ? { ...interval, unit: match.name, group: match.side === 'rock' ? group || 1 : group }
        : { ...interval, unit: '', group }
    }),
  }
}

/** How much of a set of logs was matched, in metres, by how sure it is. */
export function tally(logs: readonly { log: readonly Interval[]; matches: readonly (Match | null)[] }[]) {
  const sums = { high: 0, medium: 0, low: 0, none: 0 }
  for (const { log, matches } of logs)
    log.forEach(({ from, to, group }, index) => {
      const match = matches[index]
      // Casing and plain "overburden" name nothing that could be matched.
      if (match || group !== COVER) sums[match?.confidence ?? 'none'] += to - from
    })
  return sums
}
