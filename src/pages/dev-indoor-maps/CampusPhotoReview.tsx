import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useRead } from '@/lib/state/web/hooks'
import type { FacadeResult, FeatureKind } from '@/lib/photoMatching/facade'
import { resizedCamera, turnSilhouette } from '@/lib/photoMatching/surfaceProjection'
import type { Camera } from './campusPhoto'
import type { OverlapRequest } from './campusOverlap'
import { neighboursAtom } from './state/web'

const features: Record<FeatureKind, string> = {
  corner: 'Corners',
  roofline: 'Rooflines',
  window: 'Glazing',
  door: 'Doors',
  railing: 'Rails',
}
type Line = { x: number; y: number; u: number; v: number }
const path = ({ x, y, u, v }: Line) => 'M' + x + ' ' + y + 'L' + u + ' ' + v
export function FacadeOverlay({
  pixels,
  result,
  filter,
  compareGlazing,
}: {
  pixels: ImageData
  result: FacadeResult
  filter?: FeatureKind
  compareGlazing: boolean
}) {
  const lines = result.lines.filter((l) => !filter || l.kind === filter)
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full"
      viewBox={'0 0 ' + pixels.width + ' ' + pixels.height}
      preserveAspectRatio="none"
      aria-label="Photo edge comparison"
    >
      <g fill="none" strokeWidth="2" strokeLinecap="round">
        <path
          vectorEffect="non-scaling-stroke"
          strokeDasharray="5 4"
          className="stroke-amber-400"
          d={lines
            .filter((l) => !l.unresolved && !l.supported)
            .map(path)
            .join(' ')}
        />
        <path
          vectorEffect="non-scaling-stroke"
          className="stroke-emerald-400"
          d={lines
            .filter((l) => !l.unresolved && l.supported)
            .map((l) => path(l.detected ?? l))
            .join(' ')}
        />
        <path
          vectorEffect="non-scaling-stroke"
          className="stroke-slate-300"
          strokeDasharray="2 5"
          d={lines
            .filter((l) => l.unresolved)
            .map(path)
            .join(' ')}
        />
        {compareGlazing && (!filter || filter === 'window') && (
          <path
            aria-label="Original Revit glazing"
            vectorEffect="non-scaling-stroke"
            className="stroke-sky-400"
            strokeDasharray="7 3"
            d={result.reference.map(path).join(' ')}
          />
        )}
        {!filter && (
          <path
            vectorEffect="non-scaling-stroke"
            className="stroke-fuchsia-400"
            strokeDasharray="1 3"
            d={result.extra.map(path).join(' ')}
          />
        )}
      </g>
    </svg>
  )
}

export function EdgeLegend({
  result,
  filter,
  compareGlazing,
  setFilter,
  toggleGlazing,
}: {
  result: FacadeResult
  filter?: FeatureKind
  compareGlazing: boolean
  setFilter: (f?: FeatureKind) => void
  toggleGlazing: () => void
}) {
  const total = result.lines.length
  const skipped = new Set(result.lines.filter((l) => l.unresolved && (!filter || l.kind === filter)).map((l) => l.id))
    .size
  if (!total) return <span>No projected reference edges in this view.</span>
  return (
    <div className="space-y-1">
      <p className="flex flex-wrap gap-x-3">
        <span>
          <span className="font-bold text-emerald-700 dark:text-emerald-300">━</span> Supported
        </span>
        <span>
          <span className="font-bold text-amber-700 dark:text-amber-300">┄</span> Check model edge
        </span>
        {!!skipped && (
          <span>
            <span className="font-bold text-slate-500">···</span> Too narrow or clipped ({skipped})
          </span>
        )}
        {!filter && (
          <span>
            <span className="font-bold text-fuchsia-700 dark:text-fuchsia-300">···</span> Photo only (
            {result.extra.length})
          </span>
        )}
      </p>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(features) as FeatureKind[]).map((kind) => {
          const lines = result.lines.filter((l) => l.kind === kind)
          const assessed = lines.filter((l) => !l.unresolved)
          return (
            <Button
              size="xs"
              key={kind}
              variant={kind === filter ? 'default' : 'outline'}
              disabled={!lines.length}
              aria-pressed={filter === kind}
              onClick={() => setFilter(kind === filter ? undefined : kind)}
            >
              {features[kind]} {assessed.filter((l) => l.supported).length}/{assessed.length}
            </Button>
          )
        })}
      </div>
      {result.reference.length > 0 && (!filter || filter === 'window') && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={compareGlazing ? 'default' : 'outline'}
            size="xs"
            aria-pressed={compareGlazing}
            onClick={toggleGlazing}
          >
            Compare Revit glazing
          </Button>
          <span>
            {compareGlazing
              ? 'Blue dashes show original Revit spans. Counts use the adjusted glass.'
              : 'Loading bay glazing includes estimated visible openings.'}
          </span>
        </div>
      )}
      <p>Counts exclude unresolved openings. Shadows and camera errors can also cause differences.</p>
    </div>
  )
}

export function Neighbours({
  request,
  apply,
  cancel,
}: {
  request: OverlapRequest
  apply: (i: number, pose: Camera) => void
  cancel: () => void
}) {
  const { data, error } = useRead(neighboursAtom(request))
  const [applied, mark] = useState<number[]>([])
  return (
    <div className="space-y-2 rounded-md border p-2 text-xs">
      <p className="font-medium" role="status">
        {error || (data ? 'Matches from photo ' + (request.reference.i + 1) : 'Checking overlapping photos…')}
      </p>
      {data?.map(({ i, matches, controls, pose, reason, median, p90, duplicate }) => (
        <div key={i} className="border-t pt-1">
          <p>
            Photo {i + 1} · {matches} matches · {controls} surface points
          </p>
          {duplicate && <p>Same framing as the reference.</p>}
          {pose && median !== null && p90 !== null ? (
            <>
              <p>
                Held out · median {median.toFixed(1)} px · P90 {p90.toFixed(1)} px
              </p>
              <Button
                variant="outline"
                size="xs"
                disabled={applied.includes(i)}
                onClick={() => {
                  apply(i, pose)
                  mark([...applied, i])
                }}
              >
                {applied.includes(i) ? 'Estimate applied' : 'Use estimate for photo ' + (i + 1)}
              </Button>
            </>
          ) : (
            <p className="text-muted-foreground">{reason}</p>
          )}
        </div>
      ))}
      {data && (
        <p className="text-muted-foreground">
          Errors use the preview resolution. They measure agreement with the reference camera.
        </p>
      )}
      <Button size="xs" variant="outline" onClick={cancel}>
        {data || error ? 'Dismiss matches' : 'Cancel matching'}
      </Button>
    </div>
  )
}

// The engine renders a whole scene. Clip it in the photo's frame, outside
// the enlarged, rotated canvas, so the background stays photographic.
export function BuildingOverlay({
  id,
  pixels,
  pose,
  result,
  outlines,
  wallsOnly,
}: {
  id: string
  pixels: ImageData
  pose: Camera
  result?: FacadeResult
  outlines: boolean
  wallsOnly: boolean
}) {
  const { width, height } = pixels
  const [held, setHeld] = useState<{ pose: Camera; rings: FacadeResult['silhouette'] }>()
  const mask = wallsOnly ? result?.wallSilhouette : result?.silhouette
  if (mask && held?.rings !== mask) setHeld({ pose, rings: mask })
  const rings =
    mask ?? (held ? turnSilhouette(held.rings, resizedCamera(held.pose, pixels), resizedCamera(pose, pixels)) : [])
  const silhouette = rings.map((ring) => 'M' + ring.join('L') + 'Z').join('')
  const structure =
    result?.lines
      .filter(
        (l) => (!wallsOnly && l.kind === 'roofline') || (l.kind === 'corner' && Math.hypot(l.u - l.x, l.v - l.y) >= 8),
      )
      .map(path)
      .join('') ?? ''
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full"
      viewBox={'0 0 ' + width + ' ' + height}
      preserveAspectRatio="none"
      aria-label="Building overlay"
    >
      <defs>
        <clipPath id={id} clipPathUnits="objectBoundingBox">
          <path clipRule="evenodd" transform={'scale(' + 1 / width + ' ' + 1 / height + ')'} d={silhouette} />
        </clipPath>
      </defs>
      {outlines && (
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <path
            vectorEffect="non-scaling-stroke"
            className="stroke-slate-950/60"
            strokeWidth="2"
            d={silhouette + structure}
          />
          <path
            vectorEffect="non-scaling-stroke"
            className="stroke-teal-200"
            strokeWidth="1.1"
            d={silhouette + structure}
          />
        </g>
      )}
    </svg>
  )
}

export function TerrainOverlay({
  pixels,
  result,
  horizon,
}: {
  pixels: ImageData
  result?: FacadeResult
  horizon?: { bare: number | null; canopy: number | null }[]
}) {
  const ridge = (field: 'bare' | 'canopy') => {
    let d = '',
      pen = false
    horizon?.forEach((point, x) => {
      const y = point[field]
      if (y === null || y < 0 || y >= pixels.height || result?.depth[Math.floor(y) * pixels.width + x]) {
        pen = false
        return
      }
      d += (pen ? 'L' : 'M') + (x + 0.5) + ' ' + y.toFixed(2)
      pen = true
    })
    return d
  }
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full"
      viewBox={'0 0 ' + pixels.width + ' ' + pixels.height}
      preserveAspectRatio="none"
      aria-label="Terrain and building comparison"
    >
      <g fill="none" strokeWidth="2" strokeLinejoin="round">
        <path
          className="stroke-teal-300"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
          d={result?.lines
            .filter((l) => l.kind === 'roofline')
            .map(path)
            .join(' ')}
        />
        <path className="stroke-amber-400" vectorEffect="non-scaling-stroke" d={ridge('bare')} />
        <path
          className="stroke-amber-400"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
          d={ridge('canopy')}
        />
      </g>
    </svg>
  )
}
