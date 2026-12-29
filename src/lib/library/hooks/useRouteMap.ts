import { useMemo, useState } from 'react'
import { routeMap } from '../../routeTools/relief'
import type { LngLat } from '../../routeTools/geometry'
import type { MapProps } from './HikeTools'

/** Both renderers use a square viewport. Pointer coordinates are fractions. */
export function useRouteMap({
  points,
  position,
  relief,
  move,
  zoom,
  track,
  selected,
  inspect,
  centre,
  stops,
}: MapProps) {
  const [drag, change] = useState<{ i: number; p: LngLat }>()
  const map = useMemo(
    () => routeMap(points, relief?.extent, zoom, centre ?? position ?? points[selected ?? -1]),
    [points, relief, zoom, position, selected, centre],
  )
  const line = points.map((p, i) => (drag?.i === i ? drag.p : p))
  const route = map.path(line)
  const paths = [
    ...(relief?.bands ?? []),
    ...(relief ? [{ d: relief.lines, stroke: '#6a654b', strokeWidth: 0.1 / zoom }] : []),
    ...(relief?.indexLines ? [{ d: relief.indexLines, stroke: '#634833', strokeWidth: 0.24 / zoom }] : []),
    { d: route, stroke: 'white', strokeWidth: 1.35 / zoom },
    { d: route, stroke: '#813176', strokeWidth: 0.78 / zoom },
    ...(track?.length ? [{ d: map.path(track), stroke: '#006fc7', strokeWidth: 0.58 / zoom }] : []),
  ]
  function dot(p: LngLat, fill: string, r = 1) {
    const [cx, cy] = map.project(p)
    return { cx, cy, r: r / zoom, fill, stroke: 'white', strokeWidth: 0.27 / zoom }
  }
  const dots = [
    ...(move
      ? line.flatMap((p, i) =>
          line.length < 80 || i === selected || i === drag?.i
            ? [dot(p, i === selected ? '#dc6805' : '#813176', i === selected ? 1.35 : 0.7)]
            : [],
        )
      : []),
    ...(stops ?? []).map((s) => dot(s.p, s.water ? '#00a7bf' : '#df7700', 1.15)),
    ...(centre ? [dot(centre, '#542554', 1.2)] : []),
    dot(line[line.length - 1], '#ba3844', 1.45),
    dot(line[0], '#146443'),
    ...(position ? [dot(position, '#0075db', 1.55)] : []),
  ]
  function start(u: number, v: number) {
    if (!move) return !!inspect
    const i = map.nearest(u, v)
    if (i < 0) return false
    change({ i, p: points[i] })
    return true
  }
  function update(u: number, v: number, end = false) {
    if (end && inspect && !move && u >= 0 && u <= 1 && v >= 0 && v <= 1) inspect(map.unproject(u, v))
    if (!drag) return
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    const p = map.unproject(clamp(u), clamp(v))
    if (end) {
      move?.(drag.i, p)
      change(undefined)
    } else change({ i: drag.i, p })
  }
  return {
    labels: relief?.labels ?? [],
    viewBox: map.viewBox,
    paths,
    dots,
    start,
    update,
    cancel: () => change(undefined),
    label:
      'N ↑ · ' + map.metres + ' m across' + (relief ? ' · grid ~' + Math.round((map.metres * zoom) / 64) + ' m' : ''),
  }
}
