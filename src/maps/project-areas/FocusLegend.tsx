/** Renders the shared focused-area key with the same hatch used on the map. */
import type { FeatureCollection } from 'geojson'
import {
  LegendItem,
  MapGradientLegendItem,
  MapLegendNote,
  MapLegendSection,
  MapSwatch,
} from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'
import type { AreaExplorerFocusDef, AreaExplorerFocusView } from '@/lib/projectAreaExplorer'
import { HatchSwatch } from './AreaHatchLayer'
import {
  FOCUS_FLOWN_COLOUR,
  FOCUS_FLOWN_TINT,
  FOCUS_GAP_COLOUR,
  focusLegend,
  focusViews,
  type FocusTilesState,
} from './focusLegendModel'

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
  const views = focusViews(state)
  const { classes, gaps, notes } = focusLegend(focus, state, tiles, view)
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
      {classes.map(({ label, color, detail }) => (
        <LegendItem key={label} color={color} swatchShape="square" label={label} value={detail} />
      ))}
      {!classes.length && state.status !== 'ready' && (
        <MapGradientLegendItem
          colors={YEAR_STOPS.map(([, c]) => c)}
          ticks={[String(YEAR_STOPS[0][0]), String(YEAR_STOPS[YEAR_STOPS.length - 1][0])]}
        />
      )}
      <MapLegendSection title="Inside the area" className="mt-2 border-t pt-2">
        {gaps.map(({ color, label, detail }) => (
          <LegendItem
            key={label}
            color={color}
            swatch={
              color === FOCUS_GAP_COLOUR ? (
                <MapSwatch color={color} className="h-3 w-5" />
              ) : (
                <HatchSwatch
                  color={color}
                  ground={color === FOCUS_FLOWN_COLOUR ? [color, FOCUS_FLOWN_TINT] : undefined}
                />
              )
            }
            label={label}
            value={detail}
          />
        ))}
      </MapLegendSection>
      {notes.map((note) => (
        <MapLegendNote key={note} className="mt-1.5">
          {note}
        </MapLegendNote>
      ))}
    </>
  )
}
