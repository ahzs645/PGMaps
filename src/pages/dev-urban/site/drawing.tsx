import { useCallback, useEffect, useMemo, useState } from 'react'
import { Crosshair, Undo2 } from 'lucide-react'
import { distanceKm, measurementCanClose, metersPerDegree } from '@pgmaps/geo-toolkit/calculations'
import { Button } from '@/components/ui/button'
import { useMap, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { InlineAlert, MapOverlay } from '@/components/ui/map-panels'
import { SELECTION_COLOR } from '@/components/ui/map-styles'
import { MapTooltipCard } from '@/components/ui/map-tooltip-card'
import { formatLength, formatMeasure } from '@/lib/format'
import { MapInstance } from '@/pages/dev-data/MapBehaviors'
import { MapClickCapture } from '@/pages/dev-interact/MapBehaviors'
import { measurementLine, measurementPreviewLine } from '@/pages/dev-interact/measurement'
import type { MeasurementMapAction } from '@/pages/dev-interact/types'
import type { DrawRequest, DrawTool, LngLat, StartDraw } from '../types'
import { areaRing, drawsPolygon } from './geometry'

interface Draft {
  request: DrawRequest
  points: LngLat[]
  error?: string
}

function instruction(tool: DrawTool, count: number) {
  switch (tool) {
    case 'place':
      return 'Choose a position on the map.'
    case 'rectangle':
      return count ? 'Choose the opposite corner.' : 'Choose the first corner.'
    case 'circle':
      return count ? 'Choose the edge of the circle.' : 'Choose the centre of the circle.'
    case 'profile':
      return count ? 'Choose the end of the profile.' : 'Choose the start of the profile.'
    case 'sightline':
      return count ? 'Choose the target.' : 'Choose the observer position.'
    case 'corridor':
      return count ? 'Choose the end of the street.' : 'Choose the start of the street.'
    default:
      return count >= 3
        ? count + ' points · Finish or tap the first point.'
        : 'Tap at least 3 ' + (tool === 'site' ? 'boundary' : 'building') + ' corners · ' + count + ' added'
  }
}

const lengthLabel = (metres: number) => (metres < 1000 ? formatMeasure(metres, 'm') : formatLength(metres))

function previewLabel(tool: DrawTool, last: LngLat, target: LngLat) {
  if (tool === 'rectangle') {
    const scale = metersPerDegree((last[1] + target[1]) / 2)
    return (
      lengthLabel(Math.abs(last[0] - target[0]) * scale.lng) +
      ' × ' +
      lengthLabel(Math.abs(last[1] - target[1]) * scale.lat)
    )
  }
  const length = lengthLabel(distanceKm(last, target) * 1000)
  return tool === 'circle' ? 'Radius ' + length : drawsPolygon(tool) ? 'Edge ' + length : length
}

/** Keep pointer and map motion local to the preview, outside the study calculation tree. */
function Sketch({
  draft: {
    request: { tool },
    points,
  },
  onAction,
}: {
  draft: Draft
  onAction: (action: MeasurementMapAction) => void
}) {
  const { map, isLoaded } = useMap()
  const [cursor, setCursor] = useState<LngLat | null>(null)
  const [center, setCenter] = useState<LngLat | null>(null)
  const polygon = drawsPolygon(tool)
  const followCursor = useCallback((point: LngLat | null) => {
    // After a desktop click the capture releases its cursor until the next move.
    // Only camera movement should switch the preview back to the centre target.
    if (point) setCenter(null)
    setCursor(point)
  }, [])

  useEffect(() => {
    if (!map || !isLoaded) return
    const followCenter = () => {
      const { lng, lat } = map.getCenter()
      setCenter([lng, lat])
      setCursor(null)
    }
    followCenter()
    map.on('move', followCenter)
    return () => {
      map.off('move', followCenter)
    }
  }, [isLoaded, map])

  const vertices = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: points.map((point, i) => ({
        type: 'Feature',
        properties: { start: i === 0 },
        geometry: { type: 'Point', coordinates: point },
      })),
    }),
    [points],
  )
  const edges = useMemo(() => measurementLine(points, 'drawing'), [points])
  const target = cursor ?? center
  const screen = target && isLoaded && map?.project(target)
  const preview =
    tool === 'circle' || tool === 'rectangle'
      ? measurementLine(target ? areaRing(tool, [...points, target]) : [], 'drawing')
      : measurementPreviewLine(points, target, 'drawing')

  return (
    <>
      <MapClickCapture
        measurementMode="drawing"
        measurementShape={polygon ? 'polygon' : 'circle'}
        measurementPoints={points}
        onMeasurementAction={onAction}
        onMeasurementCursor={followCursor}
      />
      <MapLineLayer data={edges} color={SELECTION_COLOR} width={3} opacity={1} layerOrder={5000} interactive={false} />
      <MapLineLayer
        data={preview}
        color={SELECTION_COLOR}
        width={3}
        opacity={1}
        dashArray={[2, 2]}
        layerOrder={5001}
        interactive={false}
      />
      <MapCircleLayer
        data={vertices}
        color={SELECTION_COLOR}
        strokeWidth={2}
        radius={polygon && measurementCanClose(points) ? ['case', ['get', 'start'], 8, 5] : 5}
        interactive={false}
        layerOrder={5002}
      />
      {screen && target && points.length > 0 && (
        <MapTooltipCard
          className="absolute z-10 -translate-x-1/2 whitespace-nowrap px-2 py-1 tabular-nums"
          style={{
            left: `clamp(5rem, ${screen.x}px, calc(100% - 5rem))`,
            top: screen.y > 140 ? screen.y - 44 : screen.y + 18,
          }}
        >
          {previewLabel(tool, points[points.length - 1], target)}
        </MapTooltipCard>
      )}
      {!cursor && screen && (
        <Crosshair
          aria-hidden="true"
          className="pointer-events-none absolute z-10 size-6 -translate-x-1/2 -translate-y-1/2 text-sky-600 drop-shadow-[0_0_2px_white]"
          style={{ left: screen.x, top: screen.y }}
        />
      )}
    </>
  )
}

export function useDrawing() {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [map, setMap] = useState<MapRef | null>(null)
  const start: StartDraw = useCallback((request) => setDraft({ request, points: [] }), [])
  const cancel = useCallback(() => setDraft(null), [])
  const undo = useCallback(() => {
    // Removing the last point disables Undo. Keep keyboard drawing and Escape available.
    map?.getCanvas().focus({ preventScroll: true })
    setDraft((current) => current && { request: current.request, points: current.points.slice(0, -1) })
  }, [map])

  const onAction = useCallback(
    (action: MeasurementMapAction) => {
      if (!draft) return
      const { request, points } = draft
      let next = points
      if (action.type === 'add') {
        const last = points[points.length - 1]
        if (last && last[0] === action.point[0] && last[1] === action.point[1]) {
          setDraft({ ...draft, error: 'Choose a different point.' })
          return
        }
        const first = points[0]
        const closing =
          drawsPolygon(request.tool) &&
          measurementCanClose(points) &&
          first[0] === action.point[0] &&
          first[1] === action.point[1]
        if (!closing) {
          next = [...points, action.point]
          if (drawsPolygon(request.tool) || (request.tool !== 'place' && next.length === 1)) {
            setDraft({ request, points: next })
            return
          }
        }
      } else if (!drawsPolygon(request.tool) || !measurementCanClose(points)) return

      try {
        request.onFinish(next)
        setDraft((current) => (current === draft ? null : current))
      } catch (reason) {
        // Retain the polygon for undo, or the first anchor for a corrected second tap.
        setDraft({ ...draft, error: reason instanceof Error ? reason.message : 'Could not finish this drawing.' })
      }
    },
    [draft],
  )

  const addCenter = useCallback(() => {
    if (!map) return
    const { lng, lat } = map.getCenter()
    onAction({ type: 'add', point: [lng, lat] })
  }, [map, onAction])

  useEffect(() => {
    if (!map) return
    // Place keyboard focus on the canvas for panning, point placement and cancellation.
    map.getCanvas().focus({ preventScroll: true })
  }, [map])

  useEffect(() => {
    if (!map || !draft) return
    const canvas = map.getCanvas()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
      else if (event.key === 'Backspace') undo()
      else if (event.key === 'Enter') addCenter()
      else return
      event.preventDefault()
    }
    canvas.addEventListener('keydown', handleKey)
    return () => canvas.removeEventListener('keydown', handleKey)
  }, [addCenter, cancel, draft, map, undo])

  return {
    start,
    cancel,
    active: !!draft,
    layers: draft && (
      <>
        <MapInstance onReady={setMap} />
        <Sketch draft={draft} onAction={onAction} />
      </>
    ),
    controls: draft && (
      <MapOverlay
        position="top-center"
        role="group"
        aria-label="Drawing controls"
        className="z-20 w-[calc(100%-3rem)] max-w-sm space-y-1.5 rounded-lg bg-background/95 p-2 text-foreground shadow-md"
        onKeyDown={(event) => {
          if (event.key === 'Escape') cancel()
        }}
      >
        <p role="status" className="text-center text-xs font-medium">
          {instruction(draft.request.tool, draft.points.length)}
        </p>
        {draft.error && <InlineAlert tone="error">{draft.error}</InlineAlert>}
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Button type="button" size="sm" variant="outline" className="touch:h-10" onClick={cancel}>
            Cancel
          </Button>
          {draft.request.tool !== 'place' && (
            <Button
              type="button"
              size="icon"
              variant="outline"
              title="Undo last point"
              aria-label="Undo last point"
              disabled={!draft.points.length}
              onClick={undo}
            >
              <Undo2 />
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            variant="outline"
            title="Add map centre"
            aria-label="Add map centre"
            disabled={!map}
            onClick={addCenter}
          >
            <Crosshair />
          </Button>
          {drawsPolygon(draft.request.tool) && (
            <Button
              type="button"
              size="sm"
              className="touch:h-10"
              disabled={!measurementCanClose(draft.points)}
              onClick={() => onAction({ type: 'close' })}
            >
              Finish
            </Button>
          )}
        </div>
      </MapOverlay>
    ),
  }
}
