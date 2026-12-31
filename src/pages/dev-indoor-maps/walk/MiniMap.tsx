/**
 * The small map in the corner of the walk: what is round the walker, north up, with the way they look. It is drawn on a
 * canvas of its own, as a second live map would take the picture's memory. A click opens the large one (`WalkMap.tsx`).
 */
import { useEffect, useMemo, useRef } from 'react'
import { useRead } from '@/lib/state/web/hooks'
import { buildingShapes } from '../campusSite'
import type { FloorPart } from '../floorOnMap'
import { roomTones } from '../FloorRooms'
import type { Storey } from '../mapFloors'
import { buildingPlaces } from '../photos/handPlacing'
import { campusPalette } from '../presentation'
import { floorOnMapAtom, floorOnMapIdle } from '../state/storeyPlan'
import { campusSiteAtom } from '../state/web'
import { useDark } from '../useDark'
import type { Spot } from './address'
import { metres } from './outdoors'

/** Metres from the middle to a side. */
const REACH = { indoors: 30, outdoors: 90 }
/** Milliseconds between two drawings. */
const PACE = 60
const parts: readonly FloorPart[] = ['room', 'hall', 'stairs', 'wall', 'door']

function pathOf(polygons: readonly GeoJSON.Position[][][]) {
  const path = new Path2D()
  for (const rings of polygons)
    for (const ring of rings) {
      ring.forEach(([lng, lat], i) => path[i ? 'lineTo' : 'moveTo'](...metres.at([lng, lat])))
      path.closePath()
    }
  return path
}

type Layer = { path: Path2D; fill: string; line?: string }
function useCampus(dark: boolean) {
  const { data: site } = useRead(campusSiteAtom)
  const outside = useMemo(
    (): Layer[] =>
      site
        ? [
            {
              path: pathOf(buildingShapes(site).features.flatMap(({ geometry }) => geometry.coordinates)),
              fill: dark ? '#334155' : '#d6d6d2',
              line: dark ? '#64748b' : '#a3a3a0',
            },
          ]
        : [],
    [site, dark],
  )
  const numbers = useMemo(
    () => (site ? buildingPlaces(site).map(({ id, at: [lng, lat] }) => ({ id, at: metres.at([lng, lat]) })) : []),
    [site],
  )
  return { outside, numbers }
}
function useRooms(floor: Storey | undefined, dark: boolean) {
  const { data } = useRead(floor ? floorOnMapAtom(floor) : floorOnMapIdle)
  return useMemo((): Layer[] => {
    if (!floor || !data) return []
    const tones = roomTones[dark ? 'dark' : 'light']
    return parts.flatMap((part) =>
      data.areas.features
        .filter(({ properties }) => properties.part === part)
        .map(({ geometry }) => ({
          path: pathOf(geometry.coordinates),
          fill: tones[part],
          line: part === 'room' ? (dark ? '#64748b' : '#94a3b8') : undefined,
        })),
    )
  }, [floor, data, dark])
}

/** Pixels of the numbers, and of the walker's dot. */
const [TEXT, DOT] = [10, 5]

export function MiniMap({
  where,
  floor,
  onOpen,
}: {
  /** Where the walker is at this moment. */
  where: () => Spot | undefined
  floor?: Storey
  onOpen: () => void
}) {
  const dark = useDark()
  const { outside, numbers } = useCampus(dark)
  const rooms = useRooms(floor, dark)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!canvas.current || !context) return
    const { badge } = campusPalette(dark)
    const paper = canvas.current
    let [drawn, frame, last] = ['', 0, 0]
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick)
      if (time - last < PACE) return
      last = time
      const at = where()
      if (!at) return
      const ratio = Math.min(window.devicePixelRatio, 2)
      const side = paper.clientWidth
      const [x, z] = metres.at([at.lng, at.lat])
      const now = [x.toFixed(1), z.toFixed(1), Math.round(at.bearing), side, ratio].join()
      if (now === drawn || !side) return
      drawn = now
      if (paper.width !== side * ratio) paper.width = paper.height = side * ratio
      const scale = side / 2 / (floor ? REACH.indoors : REACH.outdoors)
      const middle = side / 2
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, side, side)
      context.setTransform(
        ratio * scale,
        0,
        0,
        ratio * scale,
        ratio * (middle - x * scale),
        ratio * (middle - z * scale),
      )
      context.lineWidth = 1 / scale
      for (const { path, fill, line } of [...outside, ...rooms]) {
        context.fillStyle = fill
        context.fill(path, 'evenodd')
        if (!line) continue
        context.strokeStyle = line
        context.stroke(path)
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      if (!floor) {
        context.font = `700 ${TEXT}px sans-serif`
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        for (const { id, at } of numbers) {
          const [left, top] = [middle + (at[0] - x) * scale, middle + (at[1] - z) * scale]
          context.fillStyle = badge.building
          context.fillRect(left - TEXT * 0.8, top - TEXT * 0.7, TEXT * 1.6, TEXT * 1.4)
          context.fillStyle = badge.text
          context.fillText(id, left, top + 0.5)
        }
      }
      context.translate(middle, middle)
      context.rotate((at.bearing * Math.PI) / 180)
      context.fillStyle = '#dc262655'
      context.beginPath()
      context.moveTo(0, 0)
      context.arc(0, 0, DOT * 5, (-125 * Math.PI) / 180, (-55 * Math.PI) / 180)
      context.fill()
      context.beginPath()
      context.arc(0, 0, DOT, 0, 2 * Math.PI)
      context.fillStyle = '#dc2626'
      context.strokeStyle = '#ffffff'
      context.lineWidth = 2
      context.fill()
      context.stroke()
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [where, floor, outside, numbers, rooms, dark])
  return (
    <button
      type="button"
      aria-label="Open the map to go somewhere else"
      title="Go somewhere else (M)"
      onClick={onOpen}
      className="absolute bottom-3 right-3 size-28 overflow-hidden rounded-xl border-2 border-white/80 bg-[#eef1ea] shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-slate-500 dark:bg-slate-900 md:size-40"
    >
      <canvas ref={canvas} aria-hidden className="block size-full" />
    </button>
  )
}
