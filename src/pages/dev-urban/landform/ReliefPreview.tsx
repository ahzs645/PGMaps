import { useMemo, useRef, useState } from 'react'
import { Maximize, RotateCcw } from 'lucide-react'
import type { TerrainDisplay } from '@pgmaps/geo-toolkit/grids'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { TerrainGround, type TerrainFace } from '../../dev-forestry-roads/TerrainGround'
import { previewCamera } from '../../dev-forestry-roads/previewCamera'
import { reliefFaces, terrainObj } from './render'
import type { TerrainLayer } from './analysis'
import type { Surface } from './sources'

const NO_OVERLAYS: TerrainFace[] = []
const INITIAL = { yaw: 32, pitch: 32, scale: 2 }
type Camera = typeof INITIAL

/** This camera affects the local relief inset only. The map always retains its own pose. */
export function ReliefPreview({
  display,
  mode,
  surface,
}: {
  display: TerrainDisplay
  mode: TerrainLayer
  surface: Surface
}) {
  const [expanded, setExpanded] = useState(false)
  const [camera, setCamera] = useState(INITIAL)
  const [wireframe, setWireframe] = useState(false)
  const drag = useRef<{ x: number; y: number; origin: Camera }>()
  const faces = useMemo(() => reliefFaces(display, mode), [display, mode])
  if (!faces.length) return <p className="text-xs text-muted-foreground">Too few adjacent samples for a 3D model.</p>
  const actions = (
    <>
      <TextButton
        tone="muted"
        aria-label="Reset relief camera"
        title="Reset relief camera"
        onClick={() => setCamera(INITIAL)}
      >
        <RotateCcw className="size-3.5" />
      </TextButton>
      <TextButton
        aria-pressed={wireframe}
        tone={wireframe ? 'accent' : 'muted'}
        onClick={() => setWireframe((v) => !v)}
      >
        Mesh
      </TextButton>
      <TextButton
        title="Download the terrain in local metres without vertical exaggeration"
        onClick={() => downloadText(terrainObj(surface, display, faces), `${surface.kind}-terrain.obj`)}
      >
        OBJ
      </TextButton>
    </>
  )
  const scene = (fullscreen: boolean) => {
    const [low, high] = display.elevationRange
    const { width: columns, height: rows, dx, dy } = display.grid
    const width = fullscreen ? 980 : 420,
      height = fullscreen ? 600 : 224
    const bounds = [0, 0, columns * dx, rows * dy]
    const { project } = previewCamera({
      bounds,
      low,
      high,
      target: [bounds[2] / 2, bounds[3] / 2],
      targetZ: (low + high) / 2,
      angle: (camera.yaw * Math.PI) / 180,
      tilt: (camera.pitch * Math.PI) / 180,
      exaggeration: camera.scale,
      width,
      height,
      zoom: 1,
      pan: { x: 0, y: 0 },
    })
    return (
      <div className="space-y-2 text-xs">
        <svg
          role="img"
          aria-label={`3D relief of ${surface.name}. Drag to orbit or use the controls below.`}
          viewBox={`0 0 ${width} ${height}`}
          className={`block w-full touch-none cursor-grab rounded-md bg-gradient-to-b from-muted/90 to-muted/20 active:cursor-grabbing ${fullscreen ? 'max-h-[57dvh]' : ''}`}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return
            drag.current = { x: event.clientX, y: event.clientY, origin: camera }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
            const { x, y, origin } = drag.current
            setCamera({
              ...origin,
              yaw: ((Math.round(origin.yaw + (event.clientX - x) * 0.7) % 360) + 360) % 360,
              pitch: Math.min(85, Math.max(5, Math.round(origin.pitch + (event.clientY - y) * 0.45))),
            })
          }}
          onLostPointerCapture={() => {
            drag.current = undefined
          }}
        >
          <TerrainGround
            faces={faces}
            overlays={NO_OVERLAYS}
            project={project}
            projectionKey={JSON.stringify([width, height, camera])}
            width={width}
            height={height}
            wireframe={wireframe}
          />
        </svg>
        <div className="grid grid-cols-3 gap-3">
          <NumericRangeField
            label="Orbit"
            value={camera.yaw}
            display={`${camera.yaw}°`}
            min={0}
            max={359}
            onChange={(yaw) => setCamera({ ...camera, yaw })}
          />
          <NumericRangeField
            label="Tilt"
            value={camera.pitch}
            display={`${camera.pitch}°`}
            min={5}
            max={85}
            onChange={(pitch) => setCamera({ ...camera, pitch })}
          />
          <NumericRangeField
            label="Height"
            aria-label="Relief vertical exaggeration"
            value={camera.scale}
            display={`${camera.scale}×`}
            min={1}
            max={10}
            onChange={(scale) => setCamera({ ...camera, scale })}
          />
        </div>
      </div>
    )
  }

  // A fixed panel inside the sidebar would inherit its backdrop-filter containing block.
  // Open the expanded renderer in the standard portal and keep one camera for both sizes.
  return (
    <section aria-label="3D relief" className="min-w-0 rounded-xl border bg-card p-2">
      <div className="mb-2 flex items-center justify-between gap-1">
        <h3 className="truncate text-sm font-semibold">3D relief</h3>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          <DialogShell
            title="3D relief"
            size="xl"
            subtitle={surface.name + ' · ' + surface.datum}
            open={expanded}
            onOpenChange={setExpanded}
            trigger={
              <Button
                size="sm"
                variant="ghost"
                className="size-8 px-0"
                aria-label="Expand 3D relief"
                title="Expand 3D relief"
              >
                <Maximize />
              </Button>
            }
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Drag to orbit. OBJ exports use true height.</span>
              <span className="flex items-center gap-3">{actions}</span>
            </div>
            {scene(true)}
          </DialogShell>
        </div>
      </div>
      {expanded ? <div className="aspect-[420/224] w-full" /> : scene(false)}
    </section>
  )
}
