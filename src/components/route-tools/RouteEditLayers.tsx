import { useMemo, useRef, useState } from 'react'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { moveVertex, outAndBack } from '@/lib/routeTools/edit'
import { pointAtFraction, type LngLat } from '@/lib/routeTools/geometry'
import { cn } from '@/lib/utils'
import { useRouteCursor, type RouteCursor } from './useRouteProfile'

/** Above this many points the in-between "+" handles are left out; clicking the line still adds a point. */
const MAX_MIDPOINT_HANDLES = 150

const lineCollection = (lines: readonly (readonly LngLat[])[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: lines
    .filter((line) => line.length >= 2)
    .map((line, i) => ({
      type: 'Feature',
      properties: { id: `route-tools-${i}` },
      geometry: { type: 'LineString', coordinates: line as LngLat[] },
    })),
})

/** The marker that follows the profile chart's finger and the fly-along. Only it re-renders as they move. */
function RouteCursorMarker({ line, cursor, color }: { line: readonly LngLat[]; cursor: RouteCursor; color: string }) {
  const fraction = useRouteCursor(cursor)
  if (fraction == null || line.length < 2) return null
  const [longitude, latitude] = pointAtFraction(line, fraction)
  return (
    <MapMarker longitude={longitude} latitude={latitude}>
      <MarkerContent className="pointer-events-none">
        <div
          className="size-4 rounded-full border-2 border-white shadow-md"
          style={{ backgroundColor: color }}
          data-testid="route-cursor"
        />
      </MarkerContent>
    </MapMarker>
  )
}

export interface RouteEditLayersProps {
  /** The whole route as drawn (for an out and back, there and back). */
  line: readonly LngLat[]
  /** The points that can be edited: the outbound half of an out and back, else the line. */
  editable: readonly LngLat[]
  outAndBack: boolean
  editing: boolean
  selectedVertex: number | null
  onSelectVertex: (index: number | null) => void
  onMoveVertex: (index: number, point: LngLat) => void
  onInsertVertex: (index: number, point: LngLat) => void
  /** Stretches not along a mapped line, drawn dashed over the route. */
  straight: readonly (readonly LngLat[])[]
  cursor: RouteCursor
  color: string
  layerOrder: number
}

/** A route's editing handles, its straight stretches and the profile cursor, over the plan's own layers. */
export function RouteEditLayers(props: RouteEditLayersProps) {
  const { editable, editing, selectedVertex, onSelectVertex, onMoveVertex, onInsertVertex } = props
  // A drag previews here, without touching the plan, and commits once at its end.
  const [preview, setPreview] = useState<LngLat[] | null>(null)
  const dragged = useRef(0)
  const straight = useMemo(() => lineCollection(props.straight), [props.straight])
  const previewCollection = useMemo(
    () => lineCollection(preview ? [props.outAndBack ? outAndBack(preview) : preview] : []),
    [preview, props.outAndBack],
  )
  const midpoints = useMemo(
    () =>
      editing && editable.length <= MAX_MIDPOINT_HANDLES
        ? editable.slice(1).map((b, i): LngLat => {
            const a = editable[i]
            return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
          })
        : [],
    [editable, editing],
  )
  return (
    <>
      <MapLineLayer
        data={straight}
        color="#ffffff"
        width={2}
        dashArray={[1.5, 1.5]}
        opacity={0.95}
        interactive={false}
        layerOrder={props.layerOrder}
      />
      <MapLineLayer
        data={previewCollection}
        color={props.color}
        width={2.5}
        dashArray={[2, 1]}
        opacity={0.9}
        interactive={false}
        layerOrder={props.layerOrder + 1}
      />
      {editing &&
        midpoints.map(([longitude, latitude], i) => (
          <MapMarker
            key={`mid-${i}-${editable.length}`}
            longitude={longitude}
            latitude={latitude}
            onClick={() => onInsertVertex(i + 1, [longitude, latitude])}
          >
            <MarkerContent>
              <div
                role="button"
                aria-label={`Add a point between points ${i + 1} and ${i + 2}`}
                className="flex size-3.5 items-center justify-center rounded-full border border-foreground/40 bg-background/90 text-2xs leading-none text-foreground shadow-sm"
              >
                +
              </div>
            </MarkerContent>
          </MapMarker>
        ))}
      {editing &&
        editable.map(([longitude, latitude], i) => (
          <MapMarker
            key={`vertex-${i}`}
            longitude={longitude}
            latitude={latitude}
            draggable
            onDragStart={() => onSelectVertex(i)}
            onDrag={({ lng, lat }) => setPreview(moveVertex(editable, i, [lng, lat]))}
            onDragEnd={({ lng, lat }) => {
              dragged.current = Date.now()
              setPreview(null)
              onMoveVertex(i, [lng, lat])
            }}
            onClick={() => {
              // A drag ends with a click on the handle; it already selected the point.
              if (Date.now() - dragged.current < 250) return
              onSelectVertex(selectedVertex === i ? null : i)
            }}
          >
            <MarkerContent>
              <div
                role="button"
                aria-label={`Point ${i + 1}`}
                aria-pressed={selectedVertex === i}
                data-testid="route-vertex"
                className={cn(
                  'size-3 cursor-grab rounded-full border-2 border-white shadow-md',
                  selectedVertex === i && 'size-4 ring-2 ring-foreground',
                )}
                style={{ backgroundColor: selectedVertex === i ? '#111827' : props.color }}
              />
            </MarkerContent>
          </MapMarker>
        ))}
      <RouteCursorMarker line={props.line} cursor={props.cursor} color={props.color} />
    </>
  )
}
