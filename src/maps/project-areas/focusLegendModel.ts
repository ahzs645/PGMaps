import type { FeatureCollection } from 'geojson'
import type { LegendEntry, LegendSection } from '@/lib/mapApps/legend'
import type { AreaExplorerFocusDef, AreaExplorerFocusView } from '@/lib/projectAreaExplorer'
import { formatValue } from './areaModel'
import { densitiesOf, NO_DENSITY_COLOUR, yearColour, type FocusGround } from './focusShapes'

export const FOCUS_GAP_COLOUR = '#dc2626'
export const FOCUS_FLOWN_COLOUR = '#f59e0b'
export const FOCUS_FLOWN_TINT = 0.3
export const FOCUS_UNLISTED_HATCH = '#ffffff'

export interface FocusTilesState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  tiles: number
  years: number[]
  truncated: boolean
  error: string
  ground: FocusGround | null
  groundError: boolean
  groundIssue?: string
}

export const FOCUS_VIEW_TITLES: Record<AreaExplorerFocusView, string> = {
  tiles: 'Year of the listed point cloud',
  flights: 'Newest flight, listed or not',
  density: 'Listed density, points/m²',
}

const percent = (value: number) => formatValue(value, 'percent')

export function focusViews(state: FocusTilesState) {
  return [
    { value: 'tiles' as const, label: 'Listed', title: FOCUS_VIEW_TITLES.tiles },
    ...(state.ground ? [{ value: 'flights' as const, label: 'Flown', title: FOCUS_VIEW_TITLES.flights }] : []),
    ...(state.tiles > 0 ? [{ value: 'density' as const, label: 'Density', title: FOCUS_VIEW_TITLES.density }] : []),
  ]
}

/** The classes, flight shares and gap warnings come from the same cut on both clients. */
export function focusLegend(
  focus: AreaExplorerFocusDef,
  state: FocusTilesState,
  tiles: FeatureCollection | null,
  view: AreaExplorerFocusView,
) {
  const { ground } = state
  const densities = view === 'density' && tiles ? densitiesOf(tiles) : null
  const classes: LegendEntry[] =
    view === 'flights' && ground
      ? ground.byFlight.map(({ year, pct }) => ({ label: String(year), color: yearColour(year), detail: percent(pct) }))
      : densities
        ? [
            ...densities.classes.map(({ label, colour }) => ({ label, color: colour })),
            ...(densities.unstated ? [{ label: 'Not stated', color: NO_DENSITY_COLOUR }] : []),
          ]
        : state.years.map((year) => ({ label: String(year), color: yearColour(year) }))
  const gaps: LegendEntry[] =
    ground && focus.flown
      ? [
          view === 'flights'
            ? {
                color: FOCUS_UNLISTED_HATCH,
                label: 'That flight not listed',
                detail: percent(ground.flownPct + ground.againPct),
              }
            : { color: FOCUS_FLOWN_COLOUR, label: focus.flown.label, detail: percent(ground.flownPct) },
          { color: FOCUS_GAP_COLOUR, label: focus.flown.unflownLabel, detail: percent(ground.unflownPct) },
        ]
      : [{ color: FOCUS_GAP_COLOUR, label: focus.gapLabel }]
  const sections: LegendSection[] = [
    { title: FOCUS_VIEW_TITLES[view], entries: classes },
    { title: 'Inside the area', entries: gaps },
  ].filter(({ entries }) => entries.length)
  const notes: string[] = []
  if (ground?.flownYears.length)
    notes.push('Flown in ' + ground.flownYears.join(', ') + ' with nothing listed · ' + percent(ground.flownPct))
  if (ground?.againYears.length)
    notes.push(
      'Flown again in ' +
        ground.againYears.join(', ') +
        ' with only an older point cloud listed · ' +
        percent(ground.againPct),
    )
  if (state.status === 'loading') notes.push('Reading the LidarBC tile index…')
  if (state.status === 'error') notes.push(state.error)
  if (state.status === 'ready') {
    if (!state.tiles) notes.push('No point-cloud tile is listed in or round it.')
    else
      notes.push(
        state.tiles.toLocaleString() +
          ' point-cloud tiles listed in and round it.' +
          (state.truncated ? ' More were listed than are drawn.' : ''),
      )
    if (densities) notes.push('Density is the figure stated by the index.')
    if (state.groundError)
      notes.push((state.groundIssue ?? 'Flight coverage is unavailable.') + ' The gap is shown as one area.')
  }
  return { classes, gaps, sections, notes }
}
