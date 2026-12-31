import { useMemo } from 'react'
import { assessmentAverages, assessmentYears } from '@/lib/mapApps/assessmentHistory'
import type { AreaLevel } from '@/lib/mapApps/boundaries'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { ColourChoice } from '@/lib/mapApps/colours'
import { countTimeline } from '@/lib/mapApps/mapTimelines'
import { useTimelineView } from '@/lib/mapApps/useTimelineView'
import type { Place } from '@/lib/mapApps/places'
import { DEFAULT_YEAR, reportsInRange, type BasinReading } from '@/maps/drought/constants'
import { useCanueTimeline } from './useCanueTimeline'
import type { TimelineControl, TimelineModel } from './useTimeline'

const none: Place[] = []

/** The reports of one year, with the days they cover: the web's drought timeline spans the year shown. */
export function droughtYear(places: readonly Place[], asked: string) {
  const all = places.flatMap((p) => p.facts?.drought ?? [])
  const years = [...new Set(all.map(([start]) => start.slice(0, 4)))].sort().reverse()
  if (!years.length) return
  const year = [asked, String(DEFAULT_YEAR)].find((y) => years.includes(y)) ?? years[0]
  const reports = all.filter(([start]) => start.startsWith(year))
  const range = { from: reports[0][0], to: '' }
  for (const [start, , end] of reports) {
    if (start < range.from) range.from = start
    if ((end || start) > range.to) range.to = end || start
  }
  return { years, year, reports, range }
}

const compact = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
/** `$412K`: Hermes on iOS has no compact notation. */
export const shortMoney = (value: number) =>
  value >= 1e6 ? '$' + (value / 1e6).toFixed(2) + 'M' : '$' + compact.format(value / 1000) + 'K'

/**
 * The timelines of maps whose date changes the colours, not the records: drought, assessment and CANUE.
 * While one is open its choice takes the place of the reader's own.
 */
export function useMapDates(
  id: MapAppId | undefined,
  timeline: TimelineControl | undefined,
  places: Place[],
  results: Place[],
  choice: ColourChoice | undefined,
  level: AreaLevel | undefined,
): { model: TimelineModel; choice?: ColourChoice } | undefined {
  const basins = id === 'drought' ? places : none
  const asked = timeline?.date.slice(0, 4) || (choice?.kind === 'drought' ? choice.date.slice(0, 4) : '')
  const drought = useMemo(() => droughtYear(basins, asked), [basins, asked])
  const weeks = useTimelineView('week', drought?.range, timeline?.date ?? '', timeline?.window ?? 1)
  const weekCounts = useMemo(
    () => (drought ? countTimeline<BasinReading>('week', drought.reports, ([start]) => start) : undefined),
    [drought],
  )
  const droughtChoice = useMemo((): Extract<ColourChoice, { kind: 'drought' }> | undefined => {
    if (!drought || !weeks) return
    const { from, to } = weeks.span
    // "To date" is the year so far.
    const start = from > drought.year ? from : drought.year + '-01-01'
    return { kind: 'drought', date: to, range: { from: start, to } }
  }, [drought, weeks])
  const range = droughtChoice?.range
  const filled = useMemo(
    () => (range ? basins.filter((p) => reportsInRange(p.facts?.drought ?? [], range).length).length : 0),
    [basins, range],
  )

  const parcels = id === 'assessment' ? places : none
  const rolls = useMemo(
    () => assessmentYears(parcels.reduce((n, p) => Math.max(n, p.facts?.assessmentHistory?.length ?? 0), 0)),
    [parcels],
  )
  const rollView = useTimelineView(
    'year',
    rolls.length > 1 ? { from: rolls[0] + '-01-01', to: rolls[rolls.length - 1] + '-12-31' } : undefined,
    timeline?.date ?? '',
    1,
  )
  const averages = useMemo(
    () =>
      new Map(
        (id === 'assessment' ? assessmentAverages(results, (p) => p.facts?.assessmentHistory) : []).map((row) => [
          String(row.year),
          row.average ?? 0,
        ]),
      ),
    [id, results],
  )
  const roll = Number(rollView?.date)
  const rollChoice = useMemo((): ColourChoice => ({ kind: 'assessment', year: roll }), [roll])

  const canue = useCanueTimeline(id === 'canue' ? timeline : undefined, level, choice)
  if (!timeline) return
  if (id === 'drought' && drought)
    return {
      choice: timeline.open ? droughtChoice : undefined,
      model: {
        view: weeks,
        counts: weekCounts,
        summary: filled.toLocaleString() + ' basins with reports',
        parts: { value: drought.year, options: drought.years },
      },
    }
  if (id === 'assessment' && rollView)
    return {
      choice: timeline.open ? rollChoice : undefined,
      model: {
        view: rollView,
        counts: averages,
        summary: shortMoney(averages.get(rollView.date) ?? 0) + ' average assessed',
      },
    }
  return canue
}
