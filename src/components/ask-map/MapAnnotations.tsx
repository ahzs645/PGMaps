import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MapEffects } from '@pgmaps/geo-toolkit/map'
import { geometryBounds } from '@pgmaps/geo-toolkit/calculations/geo'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { placeLabels, type LabelSide } from '@/lib/askMap/labels'
import { tracePaths } from '@/lib/askMap/trace'
import type { Annotation } from '@/lib/askMap/types'
import { TRACE_MS, traceEffect } from './traceEffect'

export interface MapInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface MapAnnotationsProps {
  annotations: readonly Annotation[]
  /** What the panel covers of the map, in CSS px: the camera and the labels keep out of it. */
  insets: MapInsets
  /** Skip the flight and the drawing. */
  calm: boolean
  highlighted: string | null
  onHighlight: (id: string | null) => void
  onSelect: (annotation: Annotation) => void
}

const FLIGHT_MS = 900
/** The outline starts while the camera is landing. */
const TRACE_AFTER_MS = 650
/** A breath between the closed outline and the fill. */
const PAUSE_MS = 170
/** The leader line, the pill's padding and its border. */
const PILL_EXTRA = 42
const PILL_MAX = 260
const NO_EFFECTS: never[] = []

const collection = (annotations: readonly Annotation[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: annotations.map(({ id, colour, geometry }) => ({
    type: 'Feature',
    properties: { id, colour },
    geometry,
  })),
})

let ruler: CanvasRenderingContext2D | null = null
function pillWidth(label: string): number {
  ruler ??= document.createElement('canvas').getContext('2d')
  if (!ruler) return PILL_MAX
  ruler.font = `600 12px ${getComputedStyle(document.body).fontFamily}`
  return Math.min(PILL_MAX, ruler.measureText(label).width + PILL_EXTRA)
}

/** Frame the annotations in the part of the map the panel leaves free. */
export function useFrameAnnotations(insets: MapInsets, calm: boolean) {
  const { map } = useMap()
  const latest = useRef({ insets, calm })
  useLayoutEffect(() => {
    latest.current = { insets, calm }
  }, [insets, calm])
  return useMemo(
    () =>
      (annotations: readonly Annotation[], maxZoom = 14) => {
        const box = geometryBounds({
          type: 'GeometryCollection',
          geometries: annotations.map(({ geometry }) => geometry),
        })
        if (!map || !box) return
        const canvas = map.getCanvas()
        const room = latest.current.insets
        // Room beside the outermost badges for their labels.
        const beside = Math.min(140, (canvas.clientWidth - room.left - room.right) / 6)
        const above = Math.min(72, (canvas.clientHeight - room.top - room.bottom) / 9)
        map.fitBounds(box, {
          padding: {
            top: room.top + above,
            right: room.right + beside,
            bottom: room.bottom + above,
            left: room.left + beside,
          },
          maxZoom,
          duration: latest.current.calm ? 0 : FLIGHT_MS,
        })
      },
    [map],
  )
}

/**
 * What a reply put on the map. Mount it with a new `key` for each set: the camera flies there, every outline is traced
 * at once by a glowing head, then the lines thicken, the fills come up and each badge pushes its label out sideways.
 */
export function MapAnnotations({ annotations, insets, calm, highlighted, onHighlight, onSelect }: MapAnnotationsProps) {
  const { map, isLoaded } = useMap()
  const frame = useFrameAnnotations(insets, calm)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [settled, setSettled] = useState(calm)
  const [sides, setSides] = useState<Record<string, LabelSide>>({})
  const paths = useMemo(() => annotations.flatMap(tracePaths), [annotations])

  // One flight and one drawing per set.
  useEffect(() => {
    if (!isLoaded || !annotations.length) return
    frame(annotations)
    if (calm) {
      const now = setTimeout(() => setSettled(true), 0)
      return () => clearTimeout(now)
    }
    const traced = paths.length > 0
    const timers = [
      setTimeout(() => setStartedAt(performance.now()), TRACE_AFTER_MS),
      setTimeout(() => setSettled(true), TRACE_AFTER_MS + (traced ? TRACE_MS + PAUSE_MS : 0)),
    ]
    return () => timers.forEach(clearTimeout)
  }, [isLoaded, annotations, paths, calm, frame])

  // Keep the thin line under the layers until they have come up.
  const [handedOver, setHandedOver] = useState(calm)
  useEffect(() => {
    if (!settled || handedOver) return
    const timer = setTimeout(() => setHandedOver(true), 350)
    return () => clearTimeout(timer)
  }, [settled, handedOver])
  const effects = useMemo(
    () => (startedAt === null || handedOver ? NO_EFFECTS : [traceEffect(paths, startedAt)]),
    [paths, startedAt, handedOver],
  )

  const labelled = useMemo(() => annotations.filter(({ label }) => label), [annotations])
  useEffect(() => {
    if (!map || !settled) return
    const widths = labelled.map(({ label }) => pillWidth(label))
    const place = () => {
      const canvas = map.getCanvas()
      const items = labelled.map(({ id, anchor }, index) => ({ id, ...map.project(anchor), width: widths[index] }))
      const area = {
        left: insets.left,
        top: insets.top,
        right: canvas.clientWidth - insets.right,
        bottom: canvas.clientHeight - insets.bottom,
      }
      setSides((was) => {
        const next = placeLabels(
          items.map(({ id, x, y, width }) => ({ id, x, y, width })),
          area,
          was,
        )
        return Object.keys(next).every((id) => next[id] === was[id]) ? was : next
      })
    }
    place()
    map.on('move', place)
    map.on('resize', place)
    return () => {
      map.off('move', place)
      map.off('resize', place)
    }
  }, [map, settled, labelled, insets])

  const areas = useMemo(() => collection(annotations.filter(({ kind }) => kind === 'area')), [annotations])
  const roads = useMemo(() => collection(annotations.filter((a) => a.kind === 'route' && !a.dashed)), [annotations])
  const dashes = useMemo(() => collection(annotations.filter((a) => a.kind === 'route' && a.dashed)), [annotations])
  const lit = useMemo(
    () => collection(annotations.filter(({ id, kind }) => id === highlighted && kind === 'area')),
    [annotations, highlighted],
  )
  const litRoads = useMemo(
    () => collection(annotations.filter(({ id, kind }) => id === highlighted && kind === 'route')),
    [annotations, highlighted],
  )

  return (
    <>
      {/* There from the start and see-through, so the tiles are ready when the outline closes. */}
      {areas.features.length > 0 && (
        <MapFillLayer
          data={areas}
          fillColor={['get', 'colour']}
          fillOpacity={settled ? 0.2 : 0}
          lineColor={['get', 'colour']}
          lineWidth={settled ? 2.6 : 1.5}
          lineOpacity={settled ? 0.95 : 0}
          interactive={false}
        />
      )}
      {roads.features.length > 0 && (
        <MapLineLayer
          data={roads}
          color={['get', 'colour']}
          width={settled ? 4 : 1.5}
          opacity={settled ? 0.95 : 0}
          interactive={false}
        />
      )}
      {dashes.features.length > 0 && (
        <MapLineLayer
          data={dashes}
          color={['get', 'colour']}
          width={settled ? 2.6 : 1.5}
          opacity={settled ? 0.95 : 0}
          dashArray={[2, 2]}
          interactive={false}
        />
      )}
      {settled && lit.features.length > 0 && (
        <MapFillLayer
          data={lit}
          fillColor={['get', 'colour']}
          fillOpacity={0.28}
          lineColor={['get', 'colour']}
          lineWidth={4}
          lineOpacity={1}
          interactive={false}
        />
      )}
      {settled && litRoads.features.length > 0 && (
        <MapLineLayer data={litRoads} color={['get', 'colour']} width={7} opacity={1} interactive={false} />
      )}
      <MapEffects effects={effects} maxFps={60} />
      {settled &&
        labelled.map((annotation, index) => {
          const side = sides[annotation.id]
          return (
            <MapMarker key={annotation.id} longitude={annotation.anchor[0]} latitude={annotation.anchor[1]}>
              <MarkerContent>
                <button
                  type="button"
                  className="ask-badge"
                  data-side={side ?? 'hidden'}
                  data-lit={annotation.id === highlighted || undefined}
                  style={
                    {
                      '--ask-colour': annotation.colour,
                      '--ask-delay': `${Math.min(index, 8) * 45}ms`,
                    } as React.CSSProperties
                  }
                  aria-label={`${annotation.letter}: ${annotation.label}`}
                  onPointerEnter={() => onHighlight(annotation.id)}
                  onPointerLeave={() => onHighlight(null)}
                  onFocus={() => onHighlight(annotation.id)}
                  onBlur={() => onHighlight(null)}
                  onClick={() => onSelect(annotation)}
                >
                  <span className="ask-badge-dot">{annotation.letter}</span>
                  <span className="ask-badge-label">
                    <span className="ask-badge-pill">{annotation.label}</span>
                  </span>
                </button>
              </MarkerContent>
            </MapMarker>
          )
        })}
    </>
  )
}
