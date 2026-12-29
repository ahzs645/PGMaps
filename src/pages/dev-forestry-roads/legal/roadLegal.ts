/**
 * The road designer's legal review: the shared review (`@/components/legal/CaseReview`, rules in
 * `@/lib/legal/review/`) over the `road` scope's releases for the active road (`bc.fppr-roads`), and
 * over the `crossing` scope's for each mapped crossing on it (`bc.fppr-crossings`,
 * `bc.water-crossings`), fed what the designer measures. Guide:
 * docs/forestry-road-design/legal-review.md.
 *
 * - **What is measured** comes from the same functions as Review's rows: the road inside riparian
 *   screening areas away from crossings (`riparianStretches`, the `riparian-areas` row) and the
 *   cross-drain candidates without a culvert (the drainage check's summary, the `ditch-relief`
 *   row). A figure Review would not assess is withheld with the same reason, so its fact stays
 *   unknown.
 * - **What is kept** is `Alignment.legal`: the road's case and one case per mapped crossing, keyed
 *   by its register row (`mapped:<crossing id>`). A case whose crossing is no longer on the road is
 *   kept and listed, never moved to another crossing. Answers are the reviewer's: never written from
 *   a measurement or an offer without a click.
 *
 * Free of DOM and network access.
 */
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import { measured, withheld, type Measurement } from '@/lib/legal/review/measurements'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { DEFAULT_ASSESSMENT_DATE, newReviewCase, scopeInstruments } from '@/lib/legal/review/scopes'
import type { CrossingRegister, CrossingRegisterRow } from '../crossingRegister'
import type { DrainageEvidence } from '../drainageEvidence'
import { DITCH_DETAIL_CELL_M } from '../hydrology'
import type { RoadLegalRecord } from './roadLegalRecord'
import { riparianStretches } from '../streamCrossingReview'
import type { ContextFeature, Coordinate, RoadAnalysis } from '../types'

export const ROAD_RIPARIAN_OPERATION = 'road-riparian-screen-v1'
export const ROAD_CROSS_DRAIN_OPERATION = 'road-cross-drains-v1'
/** What the designer measures, for `CaseReview`'s `measures`. A crossing case measures nothing yet. */
export const ROAD_MEASURES: readonly string[] = [ROAD_RIPARIAN_OPERATION, ROAD_CROSS_DRAIN_OPERATION]
export const ROAD_INSTRUMENTS: readonly string[] = scopeInstruments('road')
export const CROSSING_INSTRUMENTS: readonly string[] = scopeInstruments('crossing')
export const ENTERED_IN = 'the road designer'
export type { RoadLegalRecord } from './roadLegalRecord'

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * The length of road inside riparian screening areas away from crossings: each stretch the Review
 * row reads, measured to the midpoints with the stations outside it, so a stretch of one station
 * still has a length.
 */
export function alongsideLength(
  stations: readonly { chainage: number; coordinate: Coordinate }[],
  context: readonly ContextFeature[],
  register: Pick<CrossingRegister, 'rows'>,
): { metres: number; uncertainMetres: number; streams: number; reviewed: number } {
  const crossings = register.rows
    .filter((row): row is CrossingRegisterRow & { mapped: NonNullable<CrossingRegisterRow['mapped']> } => !!row.mapped)
    .map((row) => ({ featureId: row.mapped.featureId, name: row.mapped.name, chainage: row.mapped.chainage }))
  const alongside = riparianStretches(stations, context, crossings).filter((s) => !s.crossing)
  const at = (chainage: number) => stations.findIndex((s) => Math.abs(s.chainage - chainage) < 1e-9)
  let metres = 0
  let uncertainMetres = 0
  for (const s of alongside) {
    const i = at(s.start)
    const j = at(s.end)
    const lo = i > 0 ? (stations[i - 1].chainage + stations[i].chainage) / 2 : s.start
    const hi = j >= 0 && j < stations.length - 1 ? (stations[j].chainage + stations[j + 1].chainage) / 2 : s.end
    const length = Math.max(0, hi - lo)
    metres += length
    if (s.uncertain) uncertainMetres += length
  }
  return {
    metres: round1(metres),
    uncertainMetres: round1(uncertainMetres),
    streams: new Set(alongside.map((s) => s.featureId)).size,
    reviewed: alongside.filter((s) => s.reviewed).length,
  }
}

/** The designer's figures for the road's rules, each withheld where Review would not assess it. */
export function roadLegalMeasurements({
  analysis,
  context,
  register,
  drainage,
}: {
  analysis: Pick<RoadAnalysis, 'stations'>
  context: readonly ContextFeature[]
  register: Pick<CrossingRegister, 'rows'>
  drainage: { record?: Pick<DrainageEvidence, 'summary' | 'grid'>; stale: boolean }
}): Measurement[] {
  const out: Measurement[] = []
  const streams = context.filter((f) => f.kind === 'stream')
  if (!streams.length)
    out.push(
      withheld(
        ROAD_RIPARIAN_OPERATION,
        'alongside-m',
        'No stream lines are in the project: the riparian areas were not tested.',
      ),
    )
  else if (!analysis.stations.length)
    out.push(
      withheld(ROAD_RIPARIAN_OPERATION, 'alongside-m', 'No sections were calculated, so the areas were not tested.'),
    )
  else {
    const m = alongsideLength(analysis.stations, context, register)
    out.push(
      measured(
        ROAD_RIPARIAN_OPERATION,
        'alongside-m',
        m.metres,
        m.metres > 0
          ? `${m.metres} m of road inside the riparian screening areas of ${m.streams} mapped stream${m.streams === 1 ? '' : 's'} away from a crossing` +
              (m.uncertainMetres
                ? `, ${m.uncertainMetres} m of it on the 100 m screen for an unresolved class or width`
                : '') +
              (m.reviewed
                ? `; ${m.reviewed} stretch${m.reviewed === 1 ? ' has' : 'es have'} a current conditional-use review`
                : '') +
              ` (road designer, ${ROAD_RIPARIAN_OPERATION}).`
          : `The road enters the riparian screening areas of the ${streams.length} mapped stream${streams.length === 1 ? '' : 's'} only at crossings (road designer, ${ROAD_RIPARIAN_OPERATION}).`,
      ),
    )
  }
  const record = drainage.record
  if (!record)
    out.push(
      withheld(ROAD_CROSS_DRAIN_OPERATION, 'unrelieved-sites', 'The drainage check has not been run on this road.'),
    )
  else if (drainage.stale)
    out.push(
      withheld(
        ROAD_CROSS_DRAIN_OPERATION,
        'unrelieved-sites',
        'The drainage check is out of date: the road, its culverts, the terrain or a limit changed since it ran.',
      ),
    )
  else if (record.grid.cellM > DITCH_DETAIL_CELL_M)
    out.push(
      withheld(
        ROAD_CROSS_DRAIN_OPERATION,
        'unrelieved-sites',
        `The drainage check ran on ${record.grid.cellM} m cells; cross-drain candidates need ${DITCH_DETAIL_CELL_M} m cells or finer, so its count is a screen.`,
      ),
    )
  else
    out.push(
      measured(
        ROAD_CROSS_DRAIN_OPERATION,
        'unrelieved-sites',
        record.summary.lowPoints,
        `${record.summary.lowPoints} cross-drain candidate${record.summary.lowPoints === 1 ? '' : 's'} without a culvert on ${record.grid.cellM} m cells (road designer, ${ROAD_CROSS_DRAIN_OPERATION}).`,
      ),
    )
  return out
}

/** The road's case: the one kept, else a new `road` case on `date`. */
export const roadCase = (
  record: RoadLegalRecord | undefined,
  date = DEFAULT_ASSESSMENT_DATE,
  library?: readonly Pack[],
) => record?.road ?? newReviewCase('road', date, library)

/** A mapped crossing's case: the one kept, else a new `crossing` case dated as the road's. */
export const crossingCase = (record: RoadLegalRecord | undefined, rowId: string, library?: readonly Pack[]) =>
  record?.crossings?.[rowId] ?? newReviewCase('crossing', roadCase(record).date, library)

export const withRoadCase = (record: RoadLegalRecord | undefined, road: ReviewCase): RoadLegalRecord => ({
  ...record,
  road,
})

export const withCrossingCase = (
  record: RoadLegalRecord | undefined,
  rowId: string,
  review: ReviewCase,
): RoadLegalRecord => ({ ...record, crossings: { ...record?.crossings, [rowId]: review } })

/** The register's mapped crossings, and kept crossing cases whose crossing is no longer on the road. */
export function crossingCases(record: RoadLegalRecord | undefined, register: Pick<CrossingRegister, 'rows'>) {
  const mapped = register.rows.filter((row) => !!row.mapped)
  const onRoad = new Set(mapped.map((row) => row.id))
  return {
    rows: mapped.map((row) => ({ row, kept: !!record?.crossings?.[row.id] })),
    modelledOnly: register.rows.filter((row) => !row.mapped).length,
    offRoad: Object.keys(record?.crossings ?? {}).filter((id) => !onRoad.has(id)),
  }
}

/** An answer offered beside a question, used only on the reviewer's click. */
export interface RoadOffer {
  fact: string
  value: boolean
  basis: string
}

/** The road's offers: that it constructs a road, when it is designed here rather than read from a mapped road. */
export function roadOffers(alignment: { mappedRoad?: unknown }): RoadOffer[] {
  if (alignment.mappedRoad) return []
  return [
    {
      fact: 'constructs-road',
      value: true,
      basis:
        'The road is designed here, not read from a mapped road. Check it is new construction, or construction on a new location, before using it.',
    },
  ]
}
