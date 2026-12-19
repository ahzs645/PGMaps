/**
 * `/dev/interact`'s measurement surfaces for a sketch kept by `useMapSketch`: a card in the map's
 * lower right on a desktop, and on a phone a sheet with an **Add point** button that places a vertex
 * at the map's centre (a circle gets a drag handle on its edge). Render it inside `<Map>` beside
 * `<MapSketch>`; pages that show tool cards elsewhere use `MapMeasurePanel` instead.
 */
import { Navigation, Redo, Undo, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { useMap } from '@/components/ui/map'
import { measureHint, measureReadout } from '@/components/ui/map-measure'
import type { MapSketchController } from '@/components/ui/map-sketch'
import {
  MOBILE_MAP_SHEET_COLLAPSE_EVENT,
  MobileFeatureCard,
  ResponsiveFeatureDetail,
} from '@/components/ui/mobile-feature-card'
import { StatGroup } from '@/components/ui/stat-group'
import { useWorkspaceInteractions } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { cn } from '@/lib/utils'
import {
  formatSketchDistance,
  type LngLat,
  type SketchMode,
  type SketchShape,
  type SketchStats,
} from '@/lib/geo/mapSketch'

// Each sheet opens at the height of its contents, so it has no taller detent to drag to.
const CIRCLE_SHEET_HEIGHT = 190
const AREA_SHEET_HEIGHT = 310

const SHAPE_TITLES: Record<SketchShape, string> = {
  polygon: 'Polygon measurement',
  line: 'Distance measurement',
  circle: 'Circle measurement',
}

export function MapMeasureOverlay({ sketch }: { sketch: MapSketchController }) {
  const { map } = useMap()
  const { state, cursor, stats } = sketch
  const { mode, shape, points } = state
  const { setCursor } = sketch

  // On a phone the circle's edge follows the map's centre until it is placed.
  useEffect(() => {
    if (!map || mode !== 'drawing' || shape !== 'circle' || points.length !== 1) return
    const updatePreviewPoint = () => {
      const center = map.getCenter()
      setCursor([center.lng, center.lat])
    }
    updatePreviewPoint()
    map.on('move', updatePreviewPoint)
    return () => {
      map.off('move', updatePreviewPoint)
      setCursor(null)
    }
  }, [map, mode, points.length, shape, setCursor])

  if (mode === 'idle') return null

  const addCenterPoint = () => {
    const center = map?.getCenter()
    if (!center) return
    sketch.add([center.lng, center.lat])
  }

  return (
    <>
      <MobileMeasurementSheet
        measurementMode={mode}
        measurementShape={shape}
        measurementStats={stats}
        measurementPoints={points}
        measurementCursor={cursor}
        canClose={sketch.canFinish || mode === 'complete'}
        canUndo={sketch.canUndo}
        canRedo={sketch.canRedo}
        onCenter={() => {
          if (!map || !points.length) return
          if (shape === 'circle' || points.length === 1) map.easeTo({ center: points[0] })
          else fitMapToPoints(map, points, { maxZoom: map.getZoom() })
        }}
        onAddPoint={addCenterPoint}
        onPreviewPoint={setCursor}
        onSetCircleRadiusPoint={sketch.setRadius}
        onUndo={sketch.undo}
        onRedo={sketch.redo}
        onClearMeasurement={sketch.clear}
        onFinishMeasurement={sketch.finish}
      />
      <DesktopMeasurementCard
        measurementMode={mode}
        measurementShape={shape}
        measurementStats={stats}
        pointCount={points.length}
        canClose={sketch.canFinish}
        onClearMeasurement={sketch.clear}
        onFinishMeasurement={sketch.finish}
      />
    </>
  )
}

function DesktopMeasurementCard({
  measurementMode,
  measurementShape,
  measurementStats,
  pointCount,
  canClose,
  onClearMeasurement,
  onFinishMeasurement,
}: {
  measurementMode: SketchMode
  measurementShape: SketchShape
  measurementStats: SketchStats | null
  pointCount: number
  canClose: boolean
  onClearMeasurement: () => void
  onFinishMeasurement: () => void
}) {
  return (
    <div className="absolute bottom-4 right-4 z-20 hidden w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-background/95 p-3 shadow-xl backdrop-blur md:block">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold">{SHAPE_TITLES[measurementShape]}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            {measureHint(measurementShape, measurementMode === 'drawing', pointCount)}
          </div>
        </div>
        <Button
          size="icon-xs"
          touchSize="default"
          variant="ghost"
          type="button"
          onClick={onClearMeasurement}
          aria-label="Clear measurement"
        >
          <X className="size-4" />
        </Button>
      </div>
      <StatGroup
        variant="tiles"
        size="sm"
        align="start"
        columns={2}
        className="mt-3"
        items={measureReadout(measurementShape, measurementStats)}
      />
      {measurementMode === 'drawing' && (
        <Button size="sm" className="mt-3 w-full" disabled={!canClose} onClick={onFinishMeasurement}>
          {measurementShape === 'circle' ? 'Set circle' : measurementShape === 'line' ? 'Finish line' : 'Close polygon'}
        </Button>
      )}
    </div>
  )
}

/**
 * A measurement keeps its sheet up while the map moves and on any map tap: the map is what the
 * person is drawing on. Closing the card clears the measurement, the same as Cancel.
 */
function MeasurementCard({
  title,
  subtitle,
  height,
  contentClassName,
  onClose,
  children,
}: {
  title: string
  subtitle?: string
  height: number
  contentClassName?: string
  onClose: () => void
  children: ReactNode
}) {
  const interactions = useWorkspaceInteractions()
  // Cancel and Done unmount the card without its close animation, which is what would otherwise
  // settle the controls sheet stacked behind it.
  useEffect(
    () => () => {
      interactions.dispatchEvent(new CustomEvent(MOBILE_MAP_SHEET_COLLAPSE_EVENT))
    },
    [interactions],
  )
  return (
    <ResponsiveFeatureDetail
      card={
        <MobileFeatureCard
          title={title}
          subtitle={subtitle}
          stackId="measurement"
          cardKey={title}
          height={height}
          initialVisibleHeight={height}
          contentClassName={contentClassName}
          collapseOnMapInteraction={false}
          closeOnBlankMapClick={false}
          showDockAction={false}
          closeLabel="Close measurement"
          onClose={onClose}
        >
          {children}
        </MobileFeatureCard>
      }
    />
  )
}

function MobileMeasurementSheet({
  measurementMode,
  measurementShape,
  measurementStats,
  measurementPoints,
  measurementCursor,
  canClose,
  canUndo,
  canRedo,
  onCenter,
  onAddPoint,
  onPreviewPoint,
  onSetCircleRadiusPoint,
  onUndo,
  onRedo,
  onClearMeasurement,
  onFinishMeasurement,
}: {
  measurementMode: SketchMode
  measurementShape: SketchShape
  measurementStats: SketchStats | null
  measurementPoints: readonly LngLat[]
  measurementCursor: LngLat | null
  canClose: boolean
  canUndo: boolean
  canRedo: boolean
  onCenter: () => void
  onAddPoint: () => void
  onPreviewPoint: (point: LngLat | null) => void
  onSetCircleRadiusPoint: (point: LngLat) => void
  onUndo: () => void
  onRedo: () => void
  onClearMeasurement: () => void
  onFinishMeasurement: () => void
}) {
  const centerButton = (
    <Button
      type="button"
      variant="outline"
      size="icon-lg"
      className="pointer-events-auto"
      onClick={onCenter}
      disabled={!measurementPoints.length}
      aria-label="Center on measurement"
    >
      <Navigation className="size-5" />
    </Button>
  )

  if (measurementShape === 'circle') {
    return (
      <>
        <div className="pointer-events-none absolute inset-0 z-40 md:hidden">
          <MobileCircleCanvas
            measurementMode={measurementMode}
            measurementPoints={measurementPoints}
            measurementCursor={measurementCursor}
            measurementStats={measurementStats}
            onPreviewPoint={onPreviewPoint}
            onSetCircleRadiusPoint={onSetCircleRadiusPoint}
          />

          <div
            className="absolute inset-x-0 z-20 flex items-center justify-center gap-2"
            style={{ bottom: CIRCLE_SHEET_HEIGHT + 8 }}
          >
            {measurementMode === 'drawing' && (
              <>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="pointer-events-auto"
                  onClick={onClearMeasurement}
                >
                  Cancel
                </Button>
                <IconToolbarButton label="Undo" disabled={!canUndo} onClick={onUndo} size="icon-lg">
                  <Undo className="size-4" />
                </IconToolbarButton>
                <IconToolbarButton label="Redo" disabled={!canRedo} onClick={onRedo} size="icon-lg">
                  <Redo className="size-4" />
                </IconToolbarButton>
              </>
            )}
            {centerButton}
          </div>
        </div>

        <MeasurementCard title="Circle measurement" height={CIRCLE_SHEET_HEIGHT} onClose={onClearMeasurement}>
          <Button className="min-h-12 w-full" onClick={measurementMode === 'drawing' ? onAddPoint : onClearMeasurement}>
            {measurementMode === 'drawing' ? 'Add point' : 'Done'}
          </Button>
        </MeasurementCard>
      </>
    )
  }

  return (
    <>
      <div
        className="pointer-events-none absolute inset-x-0 z-40 flex items-center justify-center md:hidden"
        style={{ bottom: AREA_SHEET_HEIGHT + 8 }}
      >
        {centerButton}
      </div>

      <MeasurementCard
        title={measurementShape === 'line' ? 'Distance measurement' : 'Area measurement'}
        subtitle={
          measurementMode === 'drawing'
            ? `${measurementPoints.length} point${measurementPoints.length === 1 ? '' : 's'} placed`
            : 'Measurement is visible only in this session.'
        }
        height={AREA_SHEET_HEIGHT}
        contentClassName="p-0"
        onClose={onClearMeasurement}
      >
        <div className="flex min-h-full flex-col">
          <div className="flex-1 px-4 py-3">
            {measurementMode === 'drawing' ? (
              <Button className="w-full" onClick={onAddPoint}>
                Add point
              </Button>
            ) : null}
            <StatGroup
              variant="tiles"
              size="sm"
              align="start"
              columns={2}
              className={cn(measurementMode === 'drawing' && 'mt-3')}
              items={measureReadout(measurementShape, measurementStats)}
            />
          </div>

          <div
            role="toolbar"
            className="flex items-center gap-2 border-t border-border bg-muted/35 px-3 py-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]"
          >
            <Button variant="secondary" size="sm" onClick={onClearMeasurement}>
              Cancel
            </Button>
            <div className="min-w-0 flex-1" />
            <IconToolbarButton label="Undo" disabled={!canUndo || measurementMode !== 'drawing'} onClick={onUndo}>
              <Undo className="size-4" />
            </IconToolbarButton>
            <IconToolbarButton label="Redo" disabled={!canRedo || measurementMode !== 'drawing'} onClick={onRedo}>
              <Redo className="size-4" />
            </IconToolbarButton>
            <Button size="sm" disabled={!canClose || measurementMode !== 'drawing'} onClick={onFinishMeasurement}>
              Next
            </Button>
          </div>
        </div>
      </MeasurementCard>
    </>
  )
}

function MobileCircleCanvas({
  measurementMode,
  measurementPoints,
  measurementCursor,
  measurementStats,
  onPreviewPoint,
  onSetCircleRadiusPoint,
}: {
  measurementMode: SketchMode
  measurementPoints: readonly LngLat[]
  measurementCursor: LngLat | null
  measurementStats: SketchStats | null
  onPreviewPoint: (point: LngLat | null) => void
  onSetCircleRadiusPoint: (point: LngLat) => void
}) {
  const { map } = useMap()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragPointerRef = useRef<number | null>(null)
  const [edgeHandlePosition, setEdgeHandlePosition] = useState<{ x: number; y: number } | null>(null)
  const edgePoint = measurementPoints[1] ?? measurementCursor
  const canAdjust = Boolean(map && measurementPoints[0] && edgePoint)

  useEffect(() => {
    if (!map || measurementPoints.length === 0) return
    const canvas = canvasRef.current
    if (!canvas) return
    let frame = 0

    const draw = () => {
      frame = 0
      const rect = canvas.getBoundingClientRect()
      const scale = window.devicePixelRatio || 1
      const width = Math.max(1, Math.round(rect.width * scale))
      const height = Math.max(1, Math.round(rect.height * scale))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }

      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(scale, 0, 0, scale, 0, 0)
      context.clearRect(0, 0, rect.width, rect.height)

      const center = measurementPoints[0]
      const edge = measurementPoints[1] ?? measurementCursor
      if (!center || !edge) {
        setEdgeHandlePosition(null)
        return
      }

      const centerScreen = map.project(center)
      const edgeScreen = map.project(edge)
      const isDarkMode = document.documentElement.classList.contains('dark')
      const guideColor = isDarkMode ? 'rgba(255, 255, 255, 0.95)' : 'rgba(10, 10, 10, 0.78)'
      const fillColor = isDarkMode ? 'rgba(255, 255, 255, 0.10)' : 'rgba(10, 10, 10, 0.08)'
      const centerColor = isDarkMode ? '#ffffff' : '#0a0a0a'
      const labelBackground = isDarkMode ? '#ffffff' : '#0a0a0a'
      const labelForeground = isDarkMode ? '#0a0a0a' : '#ffffff'
      setEdgeHandlePosition((current) => {
        if (current && Math.abs(current.x - edgeScreen.x) < 0.5 && Math.abs(current.y - edgeScreen.y) < 0.5)
          return current
        return { x: edgeScreen.x, y: edgeScreen.y }
      })
      const radius = Math.hypot(edgeScreen.x - centerScreen.x, edgeScreen.y - centerScreen.y)
      if (radius < 2) return

      context.fillStyle = fillColor
      context.strokeStyle = guideColor
      context.lineWidth = 2
      context.setLineDash([5, 4])
      context.beginPath()
      context.arc(centerScreen.x, centerScreen.y, radius, 0, Math.PI * 2)
      context.fill()
      context.stroke()

      context.setLineDash([4, 4])
      context.beginPath()
      context.moveTo(centerScreen.x, centerScreen.y)
      context.lineTo(edgeScreen.x, edgeScreen.y)
      context.stroke()

      drawCrosshair(context, edgeScreen.x, edgeScreen.y, guideColor, fillColor)
      drawHandle(context, centerScreen.x, centerScreen.y, centerColor, 4, isDarkMode ? '#0a0a0a' : '#ffffff')
      drawHandle(context, edgeScreen.x, edgeScreen.y, '#ec4899', 8)

      if (measurementStats?.radius) {
        const label = formatSketchDistance(measurementStats.radius)
        const labelX = (centerScreen.x + edgeScreen.x) / 2
        const labelY = (centerScreen.y + edgeScreen.y) / 2
        context.font = '700 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
        const metrics = context.measureText(label)
        const labelWidth = metrics.width + 18
        const labelHeight = 26
        context.setLineDash([])
        context.fillStyle = labelBackground
        roundRect(context, labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight, 13)
        context.fill()
        context.fillStyle = labelForeground
        context.fillText(label, labelX - metrics.width / 2, labelY + 4)
      }
    }

    const scheduleDraw = () => {
      if (frame) return
      frame = window.requestAnimationFrame(draw)
    }

    scheduleDraw()
    map.on('move', scheduleDraw)
    map.on('resize', scheduleDraw)
    window.addEventListener('resize', scheduleDraw)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      map.off('move', scheduleDraw)
      map.off('resize', scheduleDraw)
      window.removeEventListener('resize', scheduleDraw)
    }
  }, [map, measurementCursor, measurementPoints, measurementStats])

  const pointFromEvent = (event: ReactPointerEvent<HTMLElement>): LngLat | null => {
    if (!map || !canvasRef.current) return null
    const rect = canvasRef.current.getBoundingClientRect()
    const point = map.unproject([event.clientX - rect.left, event.clientY - rect.top])
    return [point.lng, point.lat]
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!canAdjust) return
    event.preventDefault()
    event.stopPropagation()
    dragPointerRef.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragPointerRef.current !== event.pointerId) return
    event.preventDefault()
    const nextPoint = pointFromEvent(event)
    if (!nextPoint) return
    onPreviewPoint(nextPoint)
    onSetCircleRadiusPoint(nextPoint)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragPointerRef.current !== event.pointerId) return
    event.preventDefault()
    const nextPoint = pointFromEvent(event)
    dragPointerRef.current = null
    if (nextPoint) onSetCircleRadiusPoint(nextPoint)
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[300] h-full w-full md:hidden"
        style={{ cursor: 'var(--global-tool-cursor, default)' }}
        data-map-circle-measurement-canvas="true"
        data-measurement-mode={measurementMode}
      />
      {canAdjust && edgeHandlePosition && (
        <button
          type="button"
          aria-label="Adjust circle radius"
          className="pointer-events-auto absolute z-[301] size-11 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab rounded-full bg-transparent active:cursor-grabbing md:hidden"
          style={{ left: edgeHandlePosition.x, top: edgeHandlePosition.y }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <span className="absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-pink-500 shadow" />
        </button>
      )}
    </>
  )
}

function drawHandle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  radius: number,
  strokeColor = '#ffffff',
) {
  context.setLineDash([])
  context.fillStyle = color
  context.strokeStyle = strokeColor
  context.lineWidth = 2
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fill()
  context.stroke()
}

function drawCrosshair(context: CanvasRenderingContext2D, x: number, y: number, color: string, fillColor: string) {
  context.setLineDash([])
  context.fillStyle = fillColor
  context.strokeStyle = color
  context.lineWidth = 1.5
  context.beginPath()
  context.arc(x, y, 64, 0, Math.PI * 2)
  context.fill()
  context.stroke()

  context.beginPath()
  context.moveTo(x, y - 15)
  context.lineTo(x, y + 15)
  context.moveTo(x - 15, y)
  context.lineTo(x + 15, y)
  context.stroke()
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.beginPath()
  context.moveTo(x + radius, y)
  context.lineTo(x + width - radius, y)
  context.quadraticCurveTo(x + width, y, x + width, y + radius)
  context.lineTo(x + width, y + height - radius)
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  context.lineTo(x + radius, y + height)
  context.quadraticCurveTo(x, y + height, x, y + height - radius)
  context.lineTo(x, y + radius)
  context.quadraticCurveTo(x, y, x + radius, y)
  context.closePath()
}

function IconToolbarButton({
  label,
  disabled,
  onClick,
  size = 'icon-sm',
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  size?: 'icon-lg' | 'icon-sm'
  children: ReactNode
}) {
  return (
    <Button
      variant="outline"
      className="pointer-events-auto"
      size={size}
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
