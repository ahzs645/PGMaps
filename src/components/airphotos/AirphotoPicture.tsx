import { useState } from 'react'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { imageCorners, pointInImage, type Footprint } from '@/lib/airphotos/footprint'
import type { QuarterTurn } from '@/lib/airphotos/flyTables'

/** Metres across the close view round the point. */
export const CLOSE_VIEW_M = 900

const dist = (a: number[], b: number[]) => Math.hypot(b[0] - a[0], b[1] - a[1])

/**
 * A frame's thumbnail turned about north up, with the place marked: the whole frame, or a close view
 * centred on the place. The turn is the flight heading plus the rotation from the heading to the
 * picture's top (fly's measured rotation, or the reviewer's choice where none is measured), so with
 * the wrong rotation the picture is a quarter turn off and the mark falls on other ground: the
 * picture's roads and streams, set against the map, are the check. BC Albers grid north, within a few
 * degrees of true north here.
 */
export function AirphotoPicture({
  url,
  footprint,
  rotation,
  point,
  view,
  size = 256,
  label,
  onPixelSize,
}: {
  url: string
  footprint: Footprint
  rotation: QuarterTurn
  point: readonly [number, number]
  view: 'close' | 'frame'
  size?: number
  label: string
  /** The thumbnail's ground pixel, metres, once it has loaded. */
  onPixelSize?: (metres: number) => void
}) {
  const [failed, setFailed] = useState(false)
  const corners = imageCorners(footprint, rotation)
  const at = pointInImage(footprint, rotation, lngLatToAlbers(point[0], point[1]))
  if (corners.length !== 4 || !at) return null
  const widthM = dist(corners[0], corners[1])
  const heightM = dist(corners[0], corners[3])
  const turn = -((footprint.bearing ?? 0) + rotation)
  const scale = view === 'close' ? size / CLOSE_VIEW_M : (size * 0.7) / Math.max(widthM, heightM)
  const w = widthM * scale
  const h = heightM * scale
  const ox = at.u * w
  const oy = at.v * h
  // Close: the place at the centre, turned about it. Whole frame: the frame's centre at the centre.
  const left = view === 'close' ? size / 2 - ox : size / 2 - w / 2
  const top = view === 'close' ? size / 2 - oy : size / 2 - h / 2
  const origin = view === 'close' ? `${ox}px ${oy}px` : '50% 50%'
  return (
    <div
      className="relative overflow-hidden rounded-md bg-muted"
      style={{ width: size, height: size }}
      data-testid="airphoto-picture"
      data-view={view}
      data-rotation={rotation}
    >
      {failed ? (
        <p className="p-3 text-2xs text-muted-foreground">The province has no thumbnail for this frame.</p>
      ) : (
        <div
          className="absolute"
          style={{ left, top, width: w, height: h, transform: `rotate(${turn}deg)`, transformOrigin: origin }}
        >
          <img
            src={url}
            alt={label}
            crossOrigin="anonymous"
            className="block h-full w-full max-w-none select-none"
            draggable={false}
            onError={() => setFailed(true)}
            onLoad={(e) => onPixelSize?.(widthM / Math.max(1, e.currentTarget.naturalWidth))}
          />
          {view === 'frame' && (
            <span
              className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-red-600 shadow"
              style={{ left: ox, top: oy }}
              aria-hidden="true"
            />
          )}
        </div>
      )}
      {view === 'close' && !failed && (
        <span
          className="pointer-events-none absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-red-600 shadow-[0_0_0_1px_white]"
          aria-hidden="true"
        />
      )}
      <span className="absolute right-1 top-1 rounded-sm bg-background/80 px-1 text-2xs" aria-hidden="true">
        N↑
      </span>
    </div>
  )
}
