import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Focus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { viewerConeFeatures } from '@/lib/geo/viewerCone'
import { sweepOf } from '@/lib/photoMatching/photoPose'
import type { Camera, Spot } from './campusPhoto'
import { campusPicker, type FacadeTexture, type Model } from './campusPhotoScene'

type Props = {
  model: Model
  shots: readonly { pose?: Camera }[]
  index: number
  onSelect: (index: number) => void
  place: (spot: Spot, onBuilding: boolean) => void
  texture?: FacadeTexture
  wall?: Spot
  onWall: (spot: Spot) => void
  /** A panel to put it in, which has the title line that the buttons go on. */
  frame?: (buttons: ReactNode, body: ReactNode) => ReactNode
}

type Pixel = [number, number]

// A nearby or co-located camera must still be selectable. Keep the viewing
// cone anchored at the true eye and lead only the label away from it.
function labelAt([x, y]: Pixel, labels: Pixel[], width: number, height: number): Pixel {
  for (let ring = 0; ring <= 4; ring++) {
    const count = ring ? 6 * ring : 1
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count
      const u = x + 32 * ring * Math.sin(angle)
      const v = y + 32 * ring * Math.cos(angle)
      if (u < 14 || v < 14 || u > width - 14 || v > height - 14) continue
      if (labels.every(([a, b]) => Math.hypot(u - a, v - b) >= 29)) return [u, v]
    }
  }
  return [x, y]
}

export function CampusPhotoPlan({ model, shots, index, onSelect, place, texture, wall, onWall, frame }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const picker = useRef<ReturnType<typeof campusPicker>>(undefined)
  const pose = shots[index]?.pose
  const [mode, setMode] = useState<'place' | 'find'>('place')
  const find = mode === 'find' || !!texture
  const pick = useEffectEvent((spot: Spot, hit: boolean) => {
    if (!find) place(spot, hit)
    else if (hit) {
      setMode('find')
      onWall(spot)
    }
  })
  const cameras = useMemo(
    () =>
      shots.flatMap(({ pose }, i) => {
        if (!pose) return []
        // Same plan geometry as Visual Quality, at the scale of a building.
        const [east, , south] = model.point({ ...pose, elevation: pose.altitudeMeters })
        const range = Math.hypot(east, south)
        const sweep = sweepOf(pose)
        const cone = viewerConeFeatures(
          { ...pose, bearing: sweep.bearing, fovDegrees: sweep.hfov },
          range > 400 ? range : 55,
        ).features[0]?.geometry
        if (cone?.type !== 'Polygon') return []
        const ring = cone.coordinates[0].map(([lng, lat]) => model.point({ lng, lat, elevation: pose.altitudeMeters }))
        return [{ i, ring }]
      }),
    [shots, model],
  )
  const pins = useRef(new Map<number, HTMLButtonElement>())
  const cones = useRef(new Map<number, SVGPolygonElement>())
  const leaders = useRef(new Map<number, SVGPathElement>())
  const target = useRef<SVGCircleElement>(null)
  const centred = useRef<number>(undefined)
  useLayoutEffect(() => {
    const map = campusPicker(host.current!, model, (s, on) => pick(s, on === 'building'))
    picker.current = map
    centred.current = undefined
    return () => {
      map.dispose()
      picker.current = undefined
    }
  }, [model])
  useLayoutEffect(() => {
    const map = picker.current!
    map.overlay((project) => {
      const { clientWidth: w, clientHeight: h } = host.current!
      const labels: Pixel[] = []
      for (const { i, ring } of cameras) {
        const points = ring.map(project)
        const [x, y] = points[0]
        const pin = pins.current.get(i)!
        const hidden = x < 0 || x > w || y < 0 || y > h
        // Nothing said otherwise, a pin is out of sight with the plan when a phone shows the photo.
        pin.style.visibility = hidden ? 'hidden' : ''
        cones.current.get(i)!.setAttribute('points', points.join(' '))
        const [u, v] = hidden ? [x, y] : labelAt(points[0], labels, w, h)
        if (!hidden) labels.push([u, v])
        pin.style.left = u + 'px'
        pin.style.top = v + 'px'
        leaders.current.get(i)!.setAttribute('d', `M${x},${y} L${u},${v}`)
      }
      if (wall && target.current) {
        const [x, y] = project(model.point(wall))
        target.current.setAttribute('cx', String(x))
        target.current.setAttribute('cy', String(y))
      }
    })
    return () => map.overlay(undefined)
  }, [cameras, model, wall])
  const pixels = texture?.pixels,
    depth = texture?.depth
  useLayoutEffect(() => {
    picker.current!.project(pose, pixels && depth ? { pixels, depth } : undefined)
    // Preserve pan, orbit and zoom when selecting another visible camera.
    // A distant shot chosen from the thumbnails may be off the plan entirely.
    if (!pose) return
    const hidden = pins.current.get(index)?.style.visibility === 'hidden'
    if (pixels || centred.current === undefined || (centred.current !== index && hidden)) {
      picker.current!.centre(pose, !!pixels)
    }
    centred.current = index
  }, [pose, index, model, pixels, depth])

  const buttons = (
    <div className="flex gap-1">
      {pose && (
        <Button size="xs" variant="outline" onClick={() => picker.current?.centre(pose, !!texture)}>
          Centre camera
        </Button>
      )}
      {cameras.length > 1 && (
        <Button size="xs" variant="outline" onClick={() => picker.current?.overview(cameras.flatMap((c) => c.ring))}>
          All cameras
        </Button>
      )}
      <Button
        size="icon-xs"
        aria-label="Fit model"
        title="Fit model"
        variant="outline"
        onClick={() => picker.current?.reset()}
      >
        <Focus />
      </Button>
    </div>
  )
  const body = (
    <>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-muted">
        <div ref={host} className="absolute inset-0" />
        <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
          {cameras.map(({ i }) => (
            <g key={i} className={i === index ? 'text-primary' : 'text-foreground/60'}>
              <polygon
                ref={(node) => {
                  if (node) cones.current.set(i, node)
                  else cones.current.delete(i)
                }}
                fill="currentColor"
                fillOpacity={i === index && !texture ? 0.16 : 0.04}
                stroke="currentColor"
                strokeDasharray={i === index ? undefined : '3 3'}
              />
              <path
                ref={(node) => {
                  if (node) leaders.current.set(i, node)
                  else leaders.current.delete(i)
                }}
                stroke="currentColor"
                strokeWidth="2"
              />
            </g>
          ))}
          {wall && <circle ref={target} r="5" className="fill-primary stroke-background" strokeWidth="2" />}
        </svg>
        {cameras.map(({ i }) => (
          <Button
            ref={(node) => {
              if (node) pins.current.set(i, node)
              else pins.current.delete(i)
            }}
            key={i}
            size="icon-xs"
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary shadow"
            variant={i === index ? 'default' : 'outline'}
            aria-label={`Select camera ${i + 1}`}
            aria-pressed={i === index}
            onClick={() => onSelect(i)}
          >
            {i + 1}
          </Button>
        ))}
      </div>
      <div className="space-y-1 border-t px-2 py-1 lg:py-2">
        {cameras.length > 0 && (
          <SegmentedControl<'place' | 'find'>
            label="Model click action"
            value={find ? 'find' : 'place'}
            size="sm"
            onChange={setMode}
            options={[
              { value: 'place', label: 'Place camera', disabled: !!texture },
              { value: 'find', label: 'Find photos' },
            ]}
          />
        )}
        <p className="text-xs text-muted-foreground">
          {texture && 'Projected on visible walls. '}
          {find
            ? 'Click a wall to see which photos cover it.'
            : pose
              ? 'Click to move the camera. Shading shows direction.'
              : 'Click the camera location to search for a match.'}{' '}
          <span className="hidden lg:inline">Drag to pan and right-drag to turn.</span>
        </p>
      </div>
    </>
  )
  if (frame) return frame(buttons, body)
  return (
    <div className="flex size-full min-h-0 flex-col border-l bg-background">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b px-3 py-1 lg:py-2">
        <h2 className="text-sm font-semibold">Campus model</h2>
        {buttons}
      </div>
      {body}
    </div>
  )
}
