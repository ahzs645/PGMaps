import { useEffect, useMemo, useState } from 'react'
import { canueAggregate, type AreaLevel } from '@/lib/mapApps/boundaries'
import type { ColourChoice } from '@/lib/mapApps/colours'
import { openingViews } from '@/lib/mapApps/defaults'
import { dayOf } from '@/lib/mapApps/mapTimelines'
import { useTimelineView } from '@/lib/mapApps/useTimelineView'
import {
  collectTimelineValues,
  resolveBoundaryTimelineScale,
  resolveGridTimelineScale,
} from '@/maps/pgdata/canue/timelineScale'
import {
  getCanueV2MeasureKey,
  getCanueV2MonthKey,
  getCanueV2SelectionDate,
  getCanueV2TimelineKey,
} from '@/maps/pgdata/canue/variables'
import {
  CANUE_V2_CATALOG_URL,
  listCanueV2Selections,
  type CanueV2Catalog,
  type CanueVariableSelection,
} from '@/maps/pgdata/canueV2'
import { canuePeriod, type Aggregate, type CanueChoice } from './canue'
import { reader } from './source'
import type { TimelineControl, TimelineModel } from './useTimeline'

/** The measure on the map, at every date it is published for. */
export function canuePeriods(catalog: CanueV2Catalog, choice: ColourChoice | undefined) {
  const { family, year, property } =
    choice?.kind === 'canueData' ? choice : { ...openingViews.canue, property: openingViews.canue.field }
  const entries = listCanueV2Selections(catalog).filter((entry) => entry.family === family)
  const shown = entries.find((entry) => entry.year === year && entry.property === property)
  if (!shown) return
  const monthly = !!getCanueV2MonthKey(shown.variable)
  const measure = getCanueV2MeasureKey(shown)
  return {
    shown,
    monthly,
    periods: entries
      .filter((e) => getCanueV2MeasureKey(e) === measure && !!getCanueV2MonthKey(e.variable) === monthly)
      .sort((a, b) => getCanueV2SelectionDate(a).getTime() - getCanueV2SelectionDate(b).getTime()),
  }
}

/** Some years are not published, so a date shows the nearest period, as on the web. */
export function nearestPeriod(periods: readonly CanueVariableSelection[], day: string) {
  const at = Date.parse(day)
  const away = (p: CanueVariableSelection) => Math.abs(Date.parse(dayOf(getCanueV2SelectionDate(p))) - at)
  return periods.reduce((best, p) => (away(p) < away(best) ? p : best))
}

/** Keep the timeline's own values of a file that holds every measure of its family. */
function trimmed({ rows, ...file }: Aggregate, periods: readonly CanueVariableSelection[]): Aggregate {
  const properties = periods.filter((p) => p.year === file.year).map((p) => p.property)
  return {
    ...file,
    rows: rows.map(({ boundaryId, values }) => ({
      boundaryId,
      values: Object.fromEntries(properties.filter((p) => p in values).map((p) => [p, values[p]])),
    })),
  }
}

type Files = { key: string; read: Map<string, Aggregate | undefined> }
const none: Files = { key: '', read: new Map() }

/** CANUE's timeline: the measure on the map across the years or months it covers, on one colour scale. */
export function useCanueTimeline(
  timeline: TimelineControl | undefined,
  level: AreaLevel | undefined,
  choice: ColourChoice | undefined,
): { model: TimelineModel; choice?: CanueChoice } | undefined {
  const open = !!timeline?.open && !!level
  const [catalog, keep] = useState<CanueV2Catalog>()
  const [failed, fail] = useState(false)
  const reading = open && !catalog && !failed
  useEffect(() => {
    if (!reading) return
    const stop = new AbortController()
    void reader(stop.signal)
      .json<CanueV2Catalog>(CANUE_V2_CATALOG_URL)
      .then(
        (data) => {
          if (!stop.signal.aborted) keep(data)
        },
        () => {
          if (!stop.signal.aborted) fail(true)
        },
      )
    return () => stop.abort()
  }, [reading])
  const measure = useMemo(() => (open && catalog ? canuePeriods(catalog, choice) : undefined), [open, catalog, choice])
  const periods = measure?.periods
  const day = (p: CanueVariableSelection) => dayOf(getCanueV2SelectionDate(p))
  const view = useTimelineView(
    measure?.monthly ? 'month' : 'year',
    periods?.length ? { from: day(periods[0]), to: day(periods[periods.length - 1]) } : undefined,
    timeline?.date || (measure ? day(measure.shown).slice(0, measure.monthly ? 7 : 4) : ''),
    1,
  )
  const selection = useMemo(
    () => (periods?.length && view ? nearestPeriod(periods, view.span.from) : undefined),
    [periods, view],
  )
  const gridKm = choice?.kind === 'canueData' ? choice.grid?.km : undefined

  // Every year's areas, so a colour keeps its meaning while the timeline plays.
  const key = open && periods && !gridKm ? [level, ...periods.map((p) => p.property + p.year)].join() : ''
  const [files, setFiles] = useState<Files>(none)
  useEffect(() => {
    if (!key || !periods || !level) return
    const stop = new AbortController()
    const queue = [...new Set(periods.map((p) => canueAggregate(level, p)))].reverse()
    const read = new Map<string, Aggregate | undefined>()
    const work = async () => {
      for (let url = queue.shift(); url && !stop.signal.aborted; url = queue.shift()) {
        const file = await reader(stop.signal)
          .json<Aggregate>(url)
          .catch(() => undefined)
        if (stop.signal.aborted) return
        read.set(url, file && trimmed(file, periods))
        setFiles({ key, read: new Map(read) })
      }
    }
    void Promise.all([work(), work(), work()])
    return () => stop.abort()
  }, [key, periods, level])
  const read = files.key === key ? files.read : none.read
  const total = useMemo(
    () => (periods && level ? new Set(periods.map((p) => canueAggregate(level, p))).size : 0),
    [periods, level],
  )
  const settled = !!gridKm || (total > 0 && read.size === total)
  const scale = useMemo(() => {
    if (!periods || !level || !settled) return
    if (gridKm) return resolveGridTimelineScale(periods) ?? undefined
    return (
      resolveBoundaryTimelineScale(
        collectTimelineValues(periods, (p) => read.get(canueAggregate(level, p))?.rows ?? null),
      ) ?? undefined
    )
  }, [periods, level, settled, gridKm, read])
  const next = useMemo(() => {
    // Until every year is in, the map stays as it was: the scale would shift under it.
    if (!selection || !level || !periods || !settled) return
    const made = canuePeriod(
      read.get(canueAggregate(level, selection)),
      level,
      selection,
      periods.filter((p) => p.year === selection.year && getCanueV2MonthKey(p.variable)),
      true,
      gridKm,
    )
    if (!made || !scale) return made
    return { ...made, scale, ...(made.grid ? { grid: { ...made.grid, scale } } : {}) }
  }, [selection, level, periods, settled, read, scale, gridKm])
  const [held, hold] = useState<CanueChoice>()
  if (!open && held) hold(undefined)
  else if (next && next !== held) hold(next)
  const counts = useMemo(
    () => new Map(periods?.map((p) => [getCanueV2TimelineKey(p, !!measure?.monthly), p.count ?? 1])),
    [periods, measure?.monthly],
  )
  if (!timeline || !level) return
  const shown = next ?? held
  return {
    choice: open ? shown : undefined,
    model: {
      view,
      counts,
      failed,
      retry: () => fail(false),
      loading: catalog && !measure ? 'No dates for this measure.' : 'Loading dates…',
      summary: !settled
        ? 'Loading ' + read.size + ' of ' + total + ' years'
        : shown &&
          (gridKm ? shown.label + ' · ' + shown.period : shown.values.size.toLocaleString() + ' areas with values'),
    },
  }
}
