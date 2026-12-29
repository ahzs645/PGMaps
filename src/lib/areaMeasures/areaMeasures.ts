import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'

/**
 * Figures a PGMaps page works out for each census area, in one form the labs can read. A page writes an
 * `AreaMeasureSet` that says what its measures are, its builder writes an `AreaMeasureFile` with the values,
 * and `sets.ts` lists the set. Nothing in the labs names a page. How to add one: docs/area-measures.md.
 */
export interface AreaMeasure {
  key: string
  label: string
  shortLabel: string
  description: string
  /** `percent` holds a share from 0 to 1. */
  format: 'minutes' | 'percent' | 'count'
  direction: 'higherIsBetter' | 'higherIsWorse'
  /** Reads on its own: "more minutes means further away". */
  directionLabel: string
  /** The most the measure counts to. A value there means "this or more". */
  cap?: number
  /** Measures of the same set this one is made of, so an equation with both counts them twice. */
  parts?: string[]
}

export interface AreaMeasureSet {
  /** Part of every measure's key in a shared link, so it never changes. */
  id: string
  label: string
  /** The page the figures come from. */
  page: string
  source: string
  freshness: string
  caveat: string
  boundarySource: BoundarySource
  boundaryLevels: readonly RegionLevel[]
  /** What to pick when the study area has no values: "Worked out for Prince George's blocks." */
  requirement: string
  /** One file a place, for the places the set covers. */
  files: readonly string[]
  /** Only ever added to at the end: shared links count places. */
  measures: readonly AreaMeasure[]
}

export interface AreaMeasureLevel {
  /** The area codes the labs' boundaries carry. */
  codes: string[]
  /** By measure, one value a code. Null where there is nothing to measure: never a zero. */
  values: Record<string, (number | null)[]>
}

export interface AreaMeasureFile {
  schema: 'area-measures-v1'
  set: string
  place: string
  release: string
  levels: Partial<Record<RegionLevel, AreaMeasureLevel>>
}

/** A measure's key among the labs' metrics. */
export const areaMeasureMetricKey = (set: string, measure: string) => `areaMeasure.${set}.${measure}`

/** Opens a measure against deprivation in the Correlation Lab, where any other metric can take its place. */
export const compareInLabHref = (set: AreaMeasureSet, measure: string) =>
  `/correlation-lab?${new URLSearchParams({
    src: set.boundarySource,
    level: 'da',
    cx: 'cimdComposite',
    cy: areaMeasureMetricKey(set.id, measure),
  })}`

/** Area code to a value for each measure, under the measure's own key. */
export type AreaMeasureRows = Map<string, Record<string, number | null>>

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/**
 * The values of one level. Empty for a file of another set or form. A measure the file does not have,
 * or whose list is the wrong length, is null everywhere rather than joined to the wrong areas.
 */
export function readAreaMeasures(set: AreaMeasureSet, level: RegionLevel, payload: unknown): AreaMeasureRows {
  const file = asRecord(payload)
  if (file.schema !== 'area-measures-v1' || file.set !== set.id) return new Map()
  const { codes, values } = asRecord(asRecord(file.levels)[level])
  if (!Array.isArray(codes)) return new Map()
  const columns = set.measures.map(({ key }) => {
    const column = asRecord(values)[key]
    return { key, column: Array.isArray(column) && column.length === codes.length ? column : [] }
  })
  return new Map(
    codes.map((code, i) => [
      String(code),
      Object.fromEntries(
        columns.map(({ key, column }) => {
          const value: unknown = column[i]
          return [key, typeof value === 'number' && Number.isFinite(value) ? value : null]
        }),
      ),
    ]),
  )
}

/**
 * The mean over the smaller areas inside each larger one, counting each by `weights`, usually its people.
 * Areas with no value are left out of both sides. Null where that leaves nobody.
 */
export function weightedMeans(
  parents: readonly string[],
  codes: readonly string[],
  values: readonly (number | null)[],
  weights: readonly number[],
): (number | null)[] {
  const sums = new Map<string, { sum: number; weight: number }>()
  parents.forEach((parent, i) => {
    const value = values[i]
    if (value === null || !(weights[i] > 0)) return
    const row = sums.get(parent) ?? { sum: 0, weight: 0 }
    row.sum += value * weights[i]
    row.weight += weights[i]
    sums.set(parent, row)
  })
  return codes.map((code) => {
    const row = sums.get(code)
    return row ? row.sum / row.weight : null
  })
}

/** A block's code starts with its dissemination area's. */
const areaOfBlock = (block: string) => block.slice(0, 8)

/** One measure worked out for each block. An area's figure counts blocks by `people`, everyone unless given. */
export type BlockColumn = { values: (number | null)[]; digits: number; people?: number[] }

/** The file of a set whose figures are worked out by census block, with each dissemination area the mean of its blocks. */
export function blockMeasures(
  { id: set }: AreaMeasureSet,
  { place, release }: { place: string; release: string },
  blocks: { id: string[]; people: number[] },
  columns: Record<string, BlockColumn>,
): AreaMeasureFile {
  const parents = blocks.id.map(areaOfBlock)
  const areas = [...new Set(parents)].sort()
  const db: AreaMeasureLevel = { codes: blocks.id, values: {} }
  const da: AreaMeasureLevel = { codes: areas, values: {} }
  for (const [key, { values, digits, people = blocks.people }] of Object.entries(columns)) {
    const rounded = (value: number | null) => (value === null ? null : Number(value.toFixed(digits)))
    db.values[key] = values.map(rounded)
    const counted = weightedMeans(parents, areas, values, people)
    // An area with none of the people a figure is for still has one.
    const everyone = weightedMeans(parents, areas, values, blocks.people)
    da.values[key] = counted.map((value, i) => rounded(value ?? everyone[i]))
  }
  return { schema: 'area-measures-v1', set, place, release, levels: { da, db } }
}
