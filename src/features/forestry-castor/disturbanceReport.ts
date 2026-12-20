/**
 * disturbanceCastor's per-period `disturbanceReport` from a completed Castor run (see disturbance.ts
 * for the provenance and the upstream rules). The landscape's fixed fields come from the run's pixels;
 * age and harvest history come from each period's snapshot, the initial state included.
 */
import {
  analyseDisturbance,
  DEFAULT_DISTURBANCE_OPTIONS,
  DISTURBANCE_METRICS,
  type DisturbanceCell,
  type DisturbanceMetric,
  type DisturbanceOptions,
} from './disturbance'
import type { CastorPixel, CastorResult, CastorSnapshot } from './types'

export interface DisturbanceReportOptions extends DisturbanceOptions {
  /** Pixel zone holding the critical-habitat value; null reports one 'all' unit (upstream default). */
  habitatZone: string | null
}

export const DEFAULT_DISTURBANCE_REPORT_OPTIONS: DisturbanceReportOptions = {
  ...DEFAULT_DISTURBANCE_OPTIONS,
  habitatZone: null,
}

export type DisturbanceReportRow = {
  scenario: string
  period: number
  year: number
  /** Upstream `timeperiod`. */
  elapsedYears: number
  compartment: string
  criticalHabitat: string
  /** Upstream `total_area`: treed cells. */
  totalArea: number
  totalAreaHa: number
} & Record<DisturbanceMetric, number> &
  Record<`${DisturbanceMetric}Ha`, number>

/** What the report reads from a run: small enough to send to a worker. */
export type DisturbanceRun = Pick<CastorResult, 'scenario' | 'finalPixels'> & {
  snapshots: ReadonlyArray<Pick<CastorSnapshot, 'period' | 'year' | 'elapsedYears' | 'age' | 'harvestedYear'>>
}

export function disturbanceRun(result: CastorResult): DisturbanceRun {
  return {
    scenario: result.scenario,
    finalPixels: result.finalPixels,
    snapshots: result.snapshots.map(({ period, year, elapsedYears, age, harvestedYear }) => ({
      period,
      year,
      elapsedYears,
      age,
      harvestedYear,
    })),
  }
}

export interface DisturbanceReport {
  rows: DisturbanceReportRow[]
  notes: string[]
}

const numeric = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'boolean') return value ? 1 : 0
  return null
}

const placeholderBlock = (pixel: CastorPixel) =>
  pixel.blockId === '' || pixel.blockId === '0' || pixel.blockId === `pixel-${pixel.id}`

/** The run's fixed per-cell fields, read from the columns a castordb carries. */
export function disturbanceCells(pixels: readonly CastorPixel[], habitatZone: string | null) {
  const notes: string[] = []
  const has = (key: string) => pixels.some((pixel) => pixel.attributes && key in pixel.attributes)
  const treedColumn = has('treed')
  const roadColumns = has('roadtype') || has('roadstatus')
  if (!treedColumn)
    notes.push(
      'No treed column: total area counts cells with a stand age (dataCastor writes treed = 1 for VRI forest).',
    )
  if (!roadColumns)
    notes.push(
      'No roadtype or roadstatus column: the landscape has no roads, so road and combined buffers count cutblocks only. roadCastor, which adds roads to landings, is not ported.',
    )
  if (habitatZone && !pixels.some((pixel) => pixel.zones[habitatZone] !== undefined))
    notes.push(`No pixel has a "${habitatZone}" zone: every cell is outside critical habitat and nothing is counted.`)
  const cells: DisturbanceCell[] = pixels.map((pixel) => {
    const attributes = pixel.attributes ?? {}
    const treed = treedColumn ? numeric(attributes.treed) === 1 : !pixel.nullFields?.includes('age')
    return {
      x: pixel.x,
      y: pixel.y,
      areaHa: pixel.areaHa,
      compartment: pixel.compartment,
      habitat: habitatZone === null ? 'all' : (pixel.zones[habitatZone] ?? null),
      treed,
      inBlock: !placeholderBlock(pixel),
      roadType: numeric(attributes.roadtype),
      roadStatus: numeric(attributes.roadstatus),
      permanent: (numeric(attributes.perm_dist) ?? 0) > 0,
    }
  })
  return { cells, notes }
}

/** One report row per period, compartment and critical-habitat value. */
export function castorDisturbanceReport(
  result: DisturbanceRun,
  options: DisturbanceReportOptions = DEFAULT_DISTURBANCE_REPORT_OPTIONS,
): DisturbanceReport {
  const { cells, notes } = disturbanceCells(result.finalPixels, options.habitatZone)
  const rows: DisturbanceReportRow[] = []
  for (const snapshot of result.snapshots) {
    const analysis = analyseDisturbance(
      cells,
      {
        elapsedYears: snapshot.elapsedYears,
        age: snapshot.age,
        harvested: snapshot.harvestedYear.map((year) => year !== null),
      },
      options,
    )
    for (const group of analysis.groups) {
      const row = {
        scenario: result.scenario,
        period: snapshot.period,
        year: snapshot.year,
        elapsedYears: snapshot.elapsedYears,
        compartment: group.compartment,
        criticalHabitat: group.habitat,
        totalArea: group.totalCells,
        totalAreaHa: group.totalHa,
      } as DisturbanceReportRow
      for (const metric of DISTURBANCE_METRICS) {
        row[metric] = group.cells[metric]
        row[`${metric}Ha`] = group.ha[metric]
      }
      rows.push(row)
    }
  }
  return { rows, notes }
}
