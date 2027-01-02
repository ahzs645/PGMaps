import { useMemo, useState } from 'react'
import { useAcquisition } from '../acquisition/useAcquisition'
import { useBasemap } from '../basemap/useBasemap'
import type { Cloud } from '../cloud'
import { useSourceLayer } from '../columns/useSourceLayer'
import { joinLines, joinPoints, joinTriangles, numberFrom } from '../sceneAssembly'
import type { Bounds } from '../sceneData'
import { useBranches } from '../structure/useBranches'
import { extraList, linkedExtras, supportsExtra } from './extraCode'
import { EXTRA_BLOCK, EXTRA_NAMES, EXTRA_PICKS, extraAt, type ExtraKey, type SceneExtra } from './sceneExtra'

/** A layer's geometry with the pick numbers of its place in the list. */
function useNumbered(geometry: SceneExtra['geometry'], slot: number) {
  const first = EXTRA_PICKS + slot * EXTRA_BLOCK
  const { points, lines, triangles } = geometry ?? {}
  return {
    points: useMemo(() => points && numberFrom(points, first), [points, first]),
    lines: useMemo(() => lines && numberFrom(lines, first), [lines, first]),
    triangles: useMemo(() => triangles && numberFrom(triangles, first), [triangles, first]),
  }
}

/** The list has a fixed length, so its members can be the dependencies. */
function useJoined<T, R>(join: (...parts: T[]) => R, parts: T[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => join(...parts), parts)
}

/** Every layer of the scene besides the returns, their grids and the rasters. They last as long as the plot is open. */
export function useSceneExtras(cloud: Cloud, hash: string) {
  const [linked] = useState(() => linkedExtras(cloud, hash))
  const from = (key: ExtraKey) => ({ hash, start: linked.includes(key) })
  const basemap = useBasemap(cloud, from('basemap'))
  const source = useSourceLayer(cloud, from('source'))
  const branches = useBranches(cloud, from('branches'))
  const { scanner, occlusion, ...acquisition } = useAcquisition(cloud, {
    hash,
    scanner: linked.includes('scanner'),
    occlusion: linked.includes('occlusion'),
  })
  const list: SceneExtra[] = [basemap, source, branches, scanner, occlusion]
  const shown = list.filter((extra) => extra.visible && supportsExtra(cloud, extra.key))
  const drawing = (extra: SceneExtra) => (shown.includes(extra) ? extra.geometry : null)
  const parts = [
    useNumbered(drawing(basemap), 0),
    useNumbered(drawing(source), 1),
    useNumbered(drawing(branches), 2),
    useNumbered(drawing(scanner), 3),
    useNumbered(drawing(occlusion), 4),
  ]
  // One buffer changes at a time during playback. The others keep their identity and stay on the GPU.
  const points = useJoined(
    joinPoints,
    parts.map((g) => g.points),
  )
  const lines = useJoined(
    joinLines,
    parts.map((g) => g.lines),
  )
  const triangles = useJoined(
    joinTriangles,
    parts.map((g) => g.triangles),
  )
  const drawn = useMemo(() => ({ points, lines, triangles }), [points, lines, triangles])
  const boxes = shown.flatMap((extra) => (extra.bounds ? [extra.bounds] : []))
  return {
    basemap,
    source,
    branches,
    scanner,
    occlusion,
    acquisition,
    shown,
    drawn,
    /** True when something besides scenery is drawn. */
    content: shown.some((extra) => extra.geometry),
    ground: basemap.visible ? (basemap.ground ?? null) : null,
    /** The plot's box with every layer that reaches outside it. */
    fit: (box: Bounds): Bounds =>
      boxes.reduce<Bounds>((a, b) => a.map((v, i) => (i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i]))) as Bounds, box),
    inspection: shown.find((extra) => extra.inspection)?.inspection ?? null,
    /** Hand a pick number to its layer. Any other pick clears these layers. False when it belongs elsewhere. */
    pick(index: number | null) {
      const hit = index === null ? null : extraAt(list, index)
      for (const extra of list) if (extra !== hit?.extra) extra.clear?.()
      if (!hit) return false
      hit.extra.pick?.(hit.item)
      return true
    },
    hideAll: () => shown.forEach((extra) => extra.show(false)),
    names: shown.map((extra) => EXTRA_NAMES[extra.key]),
    code: extraList(shown.map((extra) => extra.key)) + shown.map((extra) => extra.code ?? '').join(''),
  }
}
export type SceneExtras = ReturnType<typeof useSceneExtras>
