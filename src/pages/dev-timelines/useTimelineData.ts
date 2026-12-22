import { useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import { withBase } from '@/lib/dataUrl'
import type { DroughtTimeSeries } from '@/maps/drought/types'
import { VIOLATION_RATE_SHIFT } from '@/maps/foodmap/inspectionTimeline'
import { RESTAURANT_SOURCE_PATHS, loadRestaurants } from '@/maps/foodmap/restaurantData'
import landscapeUrl from '@/pages/dev-lidar/change/landscape.sentinel.json?url'
import { nowStep, riskEvents, timeSteps, winds } from '@/pages/dev-corridor/scenario'
import type { ZoningExhibit } from '@/maps/bcassessment/bylaws/zoningInventory'
import type { DataKind } from './catalogue'
import {
  droughtReports,
  fullestLatestYear,
  inspectionsIn,
  monthlyRecord,
  yearOfRecords,
  type DroughtReport,
  type MonthlyRecord,
} from './data'
import type { Lane, Rezoning } from './variants/eventLanes'
import type { SimulatedDay } from './variants/nowLine'
import { Track } from './variants/track'
import type { SentinelGrid } from './variants/twoDates'

export type TimelineData =
  | { kind: 'year'; track: Track }
  | { kind: 'months'; record: MonthlyRecord; shift: number }
  | { kind: 'imagery' }
  | { kind: 'burn'; grid: SentinelGrid }
  | { kind: 'corridor'; day: SimulatedDay }
  | { kind: 'drought'; reports: DroughtReport[]; basins: number }
  | { kind: 'zoning'; rezonings: Rezoning[]; exhibits: ZoningExhibit[]; amendments: string[] }

let restaurants: ReturnType<typeof loadRestaurants> | null = null
function readRestaurants() {
  restaurants ??= loadRestaurants((url, init) => fetch(withBase(url), init), RESTAURANT_SOURCE_PATHS)
  // A failed read is asked for again next time.
  restaurants.catch(() => {
    restaurants = null
  })
  return restaurants
}
async function readMonths() {
  const record = monthlyRecord(await readRestaurants())
  if (!record) throw new Error('The food inspection file has no dated inspections.')
  return record
}

const laneOf = (zone: string): Lane =>
  /^(RS|RM|RT|AR)/.test(zone) ? 'homes' : /^[CM]\d/.test(zone) ? 'business' : 'other'

const READ: Record<DataKind, () => Promise<TimelineData>> = {
  async year() {
    const [places, months] = await Promise.all([readRestaurants(), readMonths()])
    const year = fullestLatestYear(months)
    return { kind: 'year', track: new Track(yearOfRecords(year, inspectionsIn(places, year))) }
  },
  async months() {
    const record = await readMonths()
    const shift = VIOLATION_RATE_SHIFT.getFullYear() * 12 + VIOLATION_RATE_SHIFT.getMonth()
    return { kind: 'months', record, shift: shift - (record.firstYear * 12 + record.firstMonth) }
  },
  imagery: () => Promise.resolve({ kind: 'imagery' }),
  async burn() {
    return { kind: 'burn', grid: await fetchJson<SentinelGrid>(landscapeUrl) }
  },
  corridor: () =>
    Promise.resolve({
      kind: 'corridor',
      day: {
        wind: timeSteps.map(({ key }) => winds.get(key) ?? 0),
        now: nowStep,
        events: riskEvents.map(({ step, condition, color, label }) => ({
          step,
          color,
          name: condition.name,
          high: label.endsWith('high risk'),
        })),
      },
    }),
  async drought() {
    const { records, basinCount } = await fetchJson<DroughtTimeSeries>('/data/drought/timeseries.json')
    return { kind: 'drought', reports: droughtReports(records), basins: basinCount }
  },
  async zoning() {
    // The registers are large modules, so they load with this scrubber rather than with the page.
    const [{ ZONING_EXHIBITS }, { ZONING_AMENDMENTS }] = await Promise.all([
      import('@/maps/bcassessment/bylaws/zoningInventory'),
      import('@/maps/bcassessment/bylaws/zoningHistory'),
    ])
    return {
      kind: 'zoning',
      exhibits: ZONING_EXHIBITS,
      rezonings: ZONING_EXHIBITS.map(({ number, adopted, expected, subject }) => ({
        number,
        adopted,
        subject,
        zone: expected,
        lane: laneOf(expected),
      })),
      amendments: ZONING_AMENDMENTS.map(({ adopted }) => adopted),
    }
  },
}

type State = Partial<Record<DataKind, TimelineData | { error: string }>>

/** The records of one kind, read when first asked for and kept for the visit. */
export function useTimelineData(kind: DataKind) {
  const [state, setState] = useState<State>({})
  const [attempt, setAttempt] = useState(0)
  const held = state[kind]
  const missing = !held
  useEffect(() => {
    if (!missing) return
    let live = true
    READ[kind]().then(
      (data) => live && setState((all) => ({ ...all, [kind]: data })),
      (reason) =>
        live &&
        setState((all) => ({
          ...all,
          [kind]: { error: reason instanceof Error ? reason.message : 'Could not read the records.' },
        })),
    )
    return () => {
      live = false
    }
  }, [kind, missing, attempt])
  const loaded = Object.values(state).filter((entry): entry is TimelineData => !!entry && 'kind' in entry)
  return {
    data: held && 'kind' in held ? held : null,
    error: held && 'error' in held ? held.error : null,
    /** Everything read so far, for the map layers that stay mounted. */
    loaded,
    retry: () => {
      setState((all) => ({ ...all, [kind]: undefined }))
      setAttempt((n) => n + 1)
    },
  }
}
