/** The legend of a focused area (`LidarBcFocusLayer`): the view it is coloured by, its classes and its gap. */
import type { FeatureCollection } from 'geojson'

import {
  LegendItem,
  MapGradientLegendItem,
  MapLegendNote,
  MapLegendSection,
  MapSwatch,
} from '@/components/ui/map-panels'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'
import type { AreaExplorerFocusDef, AreaExplorerFocusView } from '@/lib/projectAreaExplorer'

import { formatValue } from './areaModel'
import { HatchSwatch } from './AreaHatchLayer'
import { densitiesOf, NO_DENSITY_COLOUR, yearColour } from './focusShapes'
import {
  FOCUS_FLOWN_COLOUR,
  FOCUS_FLOWN_TINT,
  FOCUS_GAP_COLOUR,
  FOCUS_UNLISTED_HATCH,
  type FocusTilesState,
} from './LidarBcFocusLayer'

export const FOCUS_VIEW_TITLES: Record<AreaExplorerFocusView, string> = {
  tiles: 'Year of the listed point cloud',
  flights: 'Newest flight, listed or not',
  density: 'Listed density, points/m²',
}

const percent = (value: number) => formatValue(value, 'percent')

/** The views a focused area can be shown in, given what was read. */
export function focusViews(state: FocusTilesState): SegmentedOption<AreaExplorerFocusView>[] {
  return [
    { value: 'tiles', label: 'Listed', title: FOCUS_VIEW_TITLES.tiles },
    ...(state.ground ? [{ value: 'flights' as const, label: 'Flown', title: FOCUS_VIEW_TITLES.flights }] : []),
    ...(state.tiles > 0 ? [{ value: 'density' as const, label: 'Density', title: FOCUS_VIEW_TITLES.density }] : []),
  ]
}

export function FocusLegend({
  focus,
  state,
  tiles,
  view,
  onView,
}: {
  focus: AreaExplorerFocusDef
  state: FocusTilesState
  tiles: FeatureCollection | null
  view: AreaExplorerFocusView
  onView: (view: AreaExplorerFocusView) => void
}) {
  const { ground } = state
  const views = focusViews(state)
  const densities = view === 'density' && tiles ? densitiesOf(tiles) : null
  return (
    <>
      {views.length > 1 && (
        <SegmentedControl
          label="Colour this area by"
          size="sm"
          className="mb-2"
          value={view}
          options={views}
          onChange={onView}
        />
      )}
      {view === 'flights' && ground ? (
        ground.byFlight.map(({ year, pct }) => (
          <LegendItem
            key={year}
            color={yearColour(year)}
            swatchShape="square"
            label={String(year)}
            value={percent(pct)}
          />
        ))
      ) : densities ? (
        <>
          {densities.classes.map(({ label, colour }) => (
            <LegendItem key={label} color={colour} swatchShape="square" label={label} />
          ))}
          {densities.unstated && <LegendItem color={NO_DENSITY_COLOUR} swatchShape="square" label="Not stated" />}
        </>
      ) : state.years.length > 0 ? (
        state.years.map((year) => (
          <LegendItem key={year} color={yearColour(year)} swatchShape="square" label={String(year)} />
        ))
      ) : state.status === 'ready' ? (
        <MapLegendNote>No point-cloud tile is listed in or round it.</MapLegendNote>
      ) : (
        <MapGradientLegendItem
          colors={YEAR_STOPS.map(([, c]) => c)}
          ticks={[String(YEAR_STOPS[0][0]), String(YEAR_STOPS[YEAR_STOPS.length - 1][0])]}
        />
      )}
      <MapLegendSection title="Inside the area" className="mt-2 border-t pt-2">
        {ground && focus.flown ? (
          <>
            {view === 'flights' ? (
              <LegendItem
                color={FOCUS_UNLISTED_HATCH}
                swatch={<HatchSwatch color={FOCUS_UNLISTED_HATCH} />}
                label="That flight not listed"
                value={percent(ground.flownPct + ground.againPct)}
              />
            ) : (
              <LegendItem
                color={FOCUS_FLOWN_COLOUR}
                swatch={<HatchSwatch color={FOCUS_FLOWN_COLOUR} ground={[FOCUS_FLOWN_COLOUR, FOCUS_FLOWN_TINT]} />}
                label={focus.flown.label}
                value={percent(ground.flownPct)}
              />
            )}
            <LegendItem
              color={FOCUS_GAP_COLOUR}
              swatch={<MapSwatch color={FOCUS_GAP_COLOUR} className="h-3 w-5" />}
              label={focus.flown.unflownLabel}
              value={percent(ground.unflownPct)}
            />
            {ground.flownYears.length > 0 && (
              <MapLegendNote>
                Flown in {ground.flownYears.join(', ')} with nothing listed: {percent(ground.flownPct)}.
              </MapLegendNote>
            )}
            {ground.againYears.length > 0 && (
              <MapLegendNote>
                Flown again in {ground.againYears.join(', ')}, with only an older point cloud listed:{' '}
                {percent(ground.againPct)}.
              </MapLegendNote>
            )}
          </>
        ) : (
          <p className="flex items-center gap-2 text-xs">
            <MapSwatch color={FOCUS_GAP_COLOUR} />
            {focus.gapLabel}
          </p>
        )}
      </MapLegendSection>
      <MapLegendNote className="mt-1.5">
        {state.status === 'loading'
          ? 'Reading the LidarBC tile index…'
          : state.status === 'error'
            ? state.error
            : [
                state.tiles > 0 &&
                  `${state.tiles.toLocaleString()} point-cloud tiles listed in and round it${state.truncated ? '; more were listed than are drawn' : ''}.`,
                densities && 'Density is the figure the index states, not a count of the points.',
                state.groundError && 'What was flown could not be read, so the gap is not split.',
              ]
                .filter(Boolean)
                .join(' ')}
      </MapLegendNote>
    </>
  )
}
