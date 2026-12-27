/** What a report's assays say taken together. Free of DOM access; rules in docs/drillhole-explorer.md. */
import { gradeClass, samplesOf } from './grades'
import { withoutOverlaps } from './intervals'
import { PARTS, partOf, type DrillholePackage } from './package'
import { assayValue, intervalOf, GROUPS, METALS, type HoleData } from './sites'

const CLASSES = 6

export interface RockGrades {
  /** Index into `GROUPS`. */
  group: number
  /** Metres assayed in this rock. */
  metres: number
  /** Metres in each grade class, 0 (not detected) to 5. */
  classes: number[]
}

/** How much of each rock was assayed at each grade: by length, so many short samples do not count for more. */
export function gradeByRock(holes: readonly HoleData[], metal: number): RockGrades[] {
  const rocks = GROUPS.map((_, group) => ({ group, metres: 0, classes: Array<number>(CLASSES).fill(0) }))
  for (const { log, assays } of holes) {
    for (const { from, to, value } of withoutOverlaps(samplesOf(assays, metal))) {
      const inside = log.filter((rock) => rock.from < to && rock.to > from)
      // Split only the actual overlap. A gap elsewhere in this sample must stay unlogged.
      const ends = [...new Set(inside.flatMap((rock) => [Math.max(from, rock.from), Math.min(to, rock.to)]))].sort(
        (a, b) => a - b,
      )
      const grade = gradeClass(metal, value)
      for (let index = 1; index < ends.length; index++) {
        const start = ends[index - 1]
        const end = ends[index]
        const covering = inside.filter((rock) => rock.from < end && rock.to > start)
        for (const { group } of covering) {
          const share = (end - start) / covering.length
          rocks[group].metres += share
          rocks[group].classes[grade] += share
        }
      }
    }
  }
  return rocks.filter(({ metres }) => metres > 0).sort((a, b) => b.metres - a.metres)
}

export interface Pair {
  /** Position in the holes given. */
  hole: number
  depth: number
  x: number
  y: number
}

/** The samples assayed for both metals. */
export const pairsOf = (holes: readonly HoleData[], x: number, y: number): Pair[] =>
  holes.flatMap(({ assays }, hole) =>
    assays.flatMap(({ from, to, values }) => {
      const [a, b] = [values[x], values[y]]
      return a === null || b === null ? [] : [{ hole, depth: (from + to) / 2, x: a, y: b }]
    }),
  )

/** Spearman's: 1 when two metals always rise together, 0 when they ignore each other. Null when one never varies. */
export function rankCorrelation(pairs: readonly Pick<Pair, 'x' | 'y'>[]): number | null {
  const x = ranks(pairs.map((pair) => pair.x))
  const y = ranks(pairs.map((pair) => pair.y))
  const middle = (pairs.length - 1) / 2
  let together = 0
  let spreadX = 0
  let spreadY = 0
  x.forEach((rank, index) => {
    together += (rank - middle) * (y[index] - middle)
    spreadX += (rank - middle) ** 2
    spreadY += (y[index] - middle) ** 2
  })
  return spreadX && spreadY ? together / Math.sqrt(spreadX * spreadY) : null
}

/** Equal values share the middle of their ranks. */
function ranks(values: readonly number[]): Float64Array {
  const order = values.map((_, index) => index).sort((a, b) => values[a] - values[b])
  const ranked = new Float64Array(values.length)
  for (let start = 0; start < order.length; ) {
    let end = start
    while (end + 1 < order.length && values[order[end + 1]] === values[order[start]]) end++
    for (let index = start; index <= end; index++) ranked[order[index]] = (start + end) / 2
    start = end + 1
  }
  return ranked
}

/** The highest sample of each hole by site id, one for each of `METALS`; null where none was assayed. */
export function highestByHole(data: DrillholePackage): Map<string, (number | null)[]> {
  const highest = new Map<string, (number | null)[]>()
  for (let part = 0; part < PARTS; part++) {
    const { at, rows } = data.table(`assays-${partOf(String(part))}`, false)
    const columns = METALS.map(({ column }) => at[column])
    for (const row of rows) {
      if (!intervalOf(row, at)) continue
      const id = `h${row[at.id]}`
      let most = highest.get(id)
      if (!most) highest.set(id, (most = METALS.map(() => null)))
      columns.forEach((column, metal) => {
        const value = assayValue(row[column])
        if (value !== null) most[metal] = Math.max(most[metal] ?? 0, value)
      })
    }
  }
  return highest
}
