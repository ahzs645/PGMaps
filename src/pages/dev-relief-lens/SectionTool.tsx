/** A cross-section between two points on the fine ground, with a marker that follows the chart. */
import { useMemo } from 'react'
import { Spline } from 'lucide-react'
import { RouteProfileChart } from '@/components/route-tools/RouteProfileChart'
import {
  useRouteCursor,
  useRouteCursorStore,
  useRouteProfile,
  type FineGround,
  type RouteCursor,
} from '@/components/route-tools/useRouteProfile'
import { Button } from '@/components/ui/button'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapSketch, SKETCH_COLOR, useMapSketch, type MapSketchController } from '@/components/ui/map-sketch'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { fineGroundSampler } from '@/features/relief-lens/fineProfile'
import { readGround } from '@/features/relief-lens/ground'
import { pointAtFraction } from '@/lib/routeTools/geometry'

/** Mapterhorn rounds to 6 cm at its finest here; a rise under this is not counted. */
const FINE: FineGround = {
  sampler: fineGroundSampler(readGround, 'Ground: Mapterhorn'),
  spacingMetres: 1.4,
  hysteresisMetres: 0.25,
}

export function useSectionTool() {
  const sketch = useMapSketch()
  const cursor = useRouteCursorStore()
  return useMemo(() => ({ sketch, cursor }), [sketch, cursor])
}
type Section = { sketch: MapSketchController; cursor: RouteCursor }

function CursorMarker({ sketch, cursor }: Section) {
  const fraction = useRouteCursor(cursor)
  if (fraction === null || sketch.state.points.length < 2) return null
  const [longitude, latitude] = pointAtFraction(sketch.state.points, fraction)
  return (
    <MapMarker longitude={longitude} latitude={latitude}>
      <MarkerContent className="pointer-events-none">
        <div
          className="size-3.5 rounded-full border-2 border-white shadow-md"
          style={{ backgroundColor: SKETCH_COLOR }}
          data-testid="section-cursor"
        />
      </MarkerContent>
    </MapMarker>
  )
}

/** Inside `<Map>`. */
export function SectionLayers(section: Section) {
  if (section.sketch.state.mode === 'idle') return null
  return (
    <>
      <MapSketch sketch={section.sketch} testId="section-sketch" />
      <CursorMarker {...section} />
    </>
  )
}

const metres = (value: number) => (Number.isFinite(value) ? `${value.toFixed(1)} m` : '–')

export function SectionPanel({ sketch, cursor, onClose }: Section & { onClose: () => void }) {
  const { state } = sketch
  const line = state.mode === 'complete' ? state.points : null
  const { profile, loading, error } = useRouteProfile(line, 'dem-tiles', 'relief-lens-section', FINE)
  return (
    <MapToolPanel
      title="Cross-section"
      icon={Spline}
      aria-label="Cross-section"
      data-testid="section-panel"
      help="Heights read every 1.4 m or so from the same ground as the relief. A line under 4 km."
      onClose={onClose}
      closeLabel="Close cross-section"
      hint={
        state.mode === 'drawing'
          ? state.points.length === 0
            ? 'Click the start of the line.'
            : 'Click along the line; double-click, or press Finish, to end it.'
          : undefined
      }
      status={loading ? 'Reading the ground…' : undefined}
      actions={
        state.mode === 'drawing' ? (
          <Button size="xs" disabled={!sketch.canFinish} onClick={sketch.finish}>
            Finish line
          </Button>
        ) : (
          <Button size="xs" variant="outline" onClick={() => sketch.start('line')}>
            Draw another
          </Button>
        )
      }
    >
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      {profile && line && !error && (
        <>
          <RouteProfileChart profile={profile} color={SKETCH_COLOR} count={240} onScrub={cursor.set} />
          <ReadoutGrid
            className="text-xs"
            minColumnWidth="8.5rem"
            items={[
              { label: 'Length', value: `${Math.round(profile.lengthMetres)} m` },
              { label: 'Lowest', value: metres(profile.minMetres) },
              { label: 'Highest', value: metres(profile.maxMetres) },
              { label: 'Rise', value: metres(profile.maxMetres - profile.minMetres) },
            ]}
          />
        </>
      )}
    </MapToolPanel>
  )
}
