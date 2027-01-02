import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { Eye, X } from 'lucide-react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import type { PointSceneHandle, SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { MAP_CHROME_SURFACE } from '@/components/ui/map-overlay'
import { cn } from '@/lib/utils'
import { TextButton } from '@/components/ui/text-button'
import type { Cloud } from '../cloud'
import { ScaleBar } from '../DisplayControls'
import { num } from '../viewState'
import type { Backdrop, SheetCell } from './backdrop'

/** A sheet pick belongs only to this visible mesh. It must never enter the point or ruler state. */
export function useSheetInspection(layer: Backdrop | null) {
  const mesh = useMemo(() => layer?.inspect() ?? null, [layer])
  const [hit, setHit] = useState<{ mesh: NonNullable<typeof mesh>; cell: SheetCell } | null>(null)
  const cell = hit?.mesh === mesh ? hit.cell : null
  if (hit && !cell) setHit(null)
  function pick(index: number | null) {
    const selected = mesh?.pick(index)
    setHit(mesh && selected ? { mesh, cell: selected } : null)
  }
  return { triangles: mesh?.triangles, cell, pick }
}

function measurement(value: number, unit: string) {
  return num(value, 6) + (unit ? ' ' + unit : '')
}

export function sheetNotice(layer: Backdrop, cell: SheetCell) {
  const result = cell.value === null ? 'RGB ' + cell.rgb?.join(', ') : measurement(cell.value, layer.unit)
  return layer.label + '. ' + cell.location + '. ' + result + '.'
}

/** Project a centre ring for small cells and the actual perimeter for large cells. The marker
 * stays outside the pick buffer so even an adjacent transparent pixel remains a miss. */
function SheetMarker({
  scene,
  camera,
  cell,
}: {
  scene: ReadonlyRef<PointSceneHandle>
  camera: SceneCamera
  cell: SheetCell
}) {
  const svg = useRef<SVGSVGElement>(null)
  const refresh = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    const place = () => {
      if (!svg.current || !scene.current) return
      const { centre, stepX, stepY } = cell
      const [x, y, z] = centre
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([u, v]) => scene.current!.project([x + (u * stepX) / 2, y + (v * stepY) / 2, z]))
      const middle = scene.current.project(centre)
      let path = corners.every(Boolean) ? 'M' + corners.join('L') + 'Z' : ''
      if (middle) path += 'M' + (middle[0] - 6) + ',' + middle[1] + 'a6 6 0 1 0 12 0a6 6 0 1 0 -12 0'
      for (const edge of svg.current.querySelectorAll('path')) edge.setAttribute('d', path)
    }
    refresh.current = place
    place()
  }, [scene, camera, cell])
  useLayoutEffect(() => {
    if (!svg.current) return
    const observer = new ResizeObserver(() => refresh.current?.())
    observer.observe(svg.current)
    return () => observer.disconnect()
  }, [])
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" fill="none">
      <path stroke="#0b1925" strokeWidth={4} />
      <path stroke="white" strokeWidth={1.8} />
    </svg>
  )
}

export function SheetInspection({
  layer,
  cell,
  cloud,
  scene,
  camera,
  dismiss,
  showPoints,
}: {
  layer: Backdrop
  cell: SheetCell
  cloud: Cloud
  scene: ReadonlyRef<PointSceneHandle>
  camera: SceneCamera
  dismiss: () => void
  showPoints: () => void
}) {
  const scale = useMemo(
    () => layer.domain && resolveContinuousScale({ domain: layer.domain, colors: layer.colors }),
    [layer],
  )
  const x = cloud.origin[0] + cell.centre[0]
  const y = cloud.origin[1] + cell.centre[1]
  return (
    <>
      <SheetMarker scene={scene} camera={camera} cell={cell} />
      <section
        aria-label="Sheet inspection"
        className={cn(
          MAP_CHROME_SURFACE.panel,
          'absolute bottom-2 mb-[var(--scene-credits,0px)] left-2 z-[3] max-h-[calc(100%-76px)] w-[272px] max-w-[calc(100%-24px)] space-y-1.5 overflow-auto overscroll-contain px-3 py-2 text-xs tabular-nums text-foreground',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{layer.label}</h3>
          <Button
            variant="ghost"
            size="icon-xs"
            className="shrink-0"
            aria-label="Dismiss sheet inspection"
            onClick={dismiss}
          >
            <X />
          </Button>
        </div>
        {scale && layer.domain && (
          <ScaleBar
            domain={layer.domain}
            gradient={scale.gradient}
            picked={cell.value}
            format={(v) => measurement(v, layer.unit)}
          />
        )}
        {cell.rgb && (
          <p className="flex items-center gap-2 font-medium">
            <span
              className="size-4 rounded-sm ring-1 ring-border"
              style={{ background: 'rgb(' + cell.rgb.join(',') + ')' }}
            />
            RGB {cell.rgb.join(', ')}
            {cell.returnId !== undefined && <span>· Return {num(cell.returnId)}</span>}
          </p>
        )}
        <div className="space-y-0.5 text-[11px] text-muted-foreground">
          <p>
            {cell.location} · {num(cell.stepX, 6)} × {num(cell.stepY, 6)} m
          </p>
          <p>Cell centre · {cloud.crs ? 'EPSG:' + cloud.crs : 'Local XY'}</p>
          <p>
            {cloud.crs ? 'East' : 'X'} {num(x, 5)} m · {cloud.crs ? 'North' : 'Y'} {num(y, 5)} m
          </p>
          {layer.caption && <p>{layer.caption}</p>}
        </div>
        <TextButton
          className="inline-flex items-center gap-1 rounded-sm py-1 text-foreground hover:bg-accent"
          onClick={showPoints}
        >
          <Eye className="size-3.5" />
          Show points
        </TextButton>
      </section>
    </>
  )
}
