import {
  BufferGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Points,
  PointsMaterial,
  Vector3,
  type PerspectiveCamera,
} from 'three'
import type { CityData, CityMain, XY } from './sceneData'
import { focusOf, isShown, itemTitle } from './features'
import { meshHeight, type Ground } from './terrain'
import { cssPictureColour } from '@/lib/theme/picture'
import { networkPath } from './networkPath'
import {
  isUnderground,
  NETWORKS,
  drawnDepth,
  mainInventory,
  undatedMainColour,
  type CityLayer,
  type Selection,
  type View,
} from './cityModel'

/** One movable trace and a second set of survey markers. These are overlays in the same camera. */
export function annotation(ground: Ground) {
  const segments = new BufferGeometry()
  const dots = new BufferGeometry()
  const line = new LineSegments(
    segments,
    new LineBasicMaterial({ color: '#ffda82', transparent: true, depthTest: false, depthWrite: false }),
  )
  const marks = new Points(
    dots,
    new PointsMaterial({
      color: '#fff3ce',
      size: 8,
      sizeAttenuation: false,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    }),
  )
  line.renderOrder = 10
  marks.renderOrder = 11
  function draw(path: number[][], markers: number[], closed = false) {
    const points: number[] = []
    for (let i = 1; i < path.length; i++) points.push(...path[i - 1], ...path[i])
    if (closed && path.length > 1) points.push(...path[path.length - 1], ...path[0])
    for (const [geometry, array] of [
      [segments, points],
      [dots, markers],
    ] as const) {
      geometry.dispose()
      geometry.setAttribute('position', new Float32BufferAttribute(array, 3))
      geometry.computeBoundingSphere()
    }
  }
  function update(path: XY[], markers: XY[], offset = 2, closed = false) {
    const point = (a: XY) => [a[0], ground.surface(a) + offset, a[1]]
    draw(path.map(point), markers.flatMap(point), closed)
  }
  function main(run: CityMain) {
    draw(networkPath(ground.grid, run), [])
  }
  /** Gold on the dark city, rust on the light one. */
  function setLight(light: boolean) {
    line.material.color.set(light ? '#b45309' : '#ffda82')
    marks.material.color.set(light ? '#7c2d12' : '#fff3ce')
  }
  return { line, marks, update, main, setLight }
}

export function drawSelection(data: CityData, item: Selection | null, trace: ReturnType<typeof annotation>) {
  if (!item || item.kind === 'buildings' || item.kind === 'archive') return trace.update([], [])
  const { kind, index } = item
  const point = focusOf(data, item)
  if (kind === 'main') return trace.main(data.mains[index])
  if (kind === 'roads') return trace.update(data.roads[index].path, [point])
  if (kind === 'bikeways') return trace.update(data.bikeways![index].path, [point])
  if (kind === 'parks' || kind === 'zones' || kind === 'flood')
    return trace.update(data[kind][index].rings[0], [], 1, true)
  trace.update([], [point], kind === 'places' ? 10 : 5)
}

const landmarks = [
  'City Hall',
  'University Hospital',
  'Railway & Forestry Museum',
  'Wood Innovation and Design Centre',
  'Court House',
  'Tourism Prince George',
  'Duchess Park',
  'Connaught Hill Park',
  'Canada Games Plaza',
  'Lheidli T’enneh Memorial Park',
  'Masich Place Stadium',
  'University Hospital of Northern BC',
  'Nechako Cutbanks Park',
]

/** Measure obstacles only when a panel opens or changes size. No layout reads in the camera loop. */
function panelBounds(host: HTMLElement, repaint: () => void) {
  const stage = host.parentElement!
  let panels: Element[] = []
  let boxes: DOMRect[] = []
  let rect = host.getBoundingClientRect()
  const measure = () => {
    rect = host.getBoundingClientRect()
    boxes = panels
      .filter((p) => getComputedStyle(p).visibility !== 'hidden')
      .map((p) => p.getBoundingClientRect())
      .filter((b) => b.width && b.height)
    repaint()
  }
  const resizes = new ResizeObserver(measure)
  const watch = () => {
    resizes.disconnect()
    panels = Array.from(
      stage.querySelectorAll(
        '.city-layers,.city-right,.city-dock,.city-tools,.city-viewpoint,.city-show-record,.city-tour,.city-scale,.city-credit,.city-presentation,.city-compact-key',
      ),
    )
    resizes.observe(stage)
    for (const el of panels) resizes.observe(el)
    measure()
  }
  const changes = new MutationObserver(watch)
  changes.observe(stage, { childList: true })
  watch()
  return {
    overlaps(x: number, y: number, w: number, height = 30) {
      const a = x + rect.left,
        b = y + rect.top
      return boxes.some(
        (r) => a + w / 2 + 8 > r.left && a - w / 2 - 8 < r.right && b + 6 > r.top && b - height < r.bottom,
      )
    },
    dispose() {
      changes.disconnect()
      resizes.disconnect()
    },
  }
}

type LabelSlot = { x: number; y: number; s: number }

/** Attach a key to the projected rim of the lens. Only the drawing order is
 * meaningful. It would be misleading to point at a specific crossing or depth. */
function lensKey(
  host: HTMLElement,
  data: CityData,
  ground: Ground,
  camera: PerspectiveCamera,
  panels: ReturnType<typeof panelBounds>,
) {
  const key = document.createElement('div')
  key.className = 'city-network-key'
  const rows = mainInventory(data.mains).map(({ kind, first, undated }) => {
    const row = document.createElement('span')
    row.textContent = NETWORKS[kind].key
    row.className = 'is-' + kind
    key.append(row)
    return { kind, row, first, undated }
  })
  const unknown = document.createElement('span')
  unknown.textContent = 'No year'
  unknown.style.color = undatedMainColour
  key.append(unknown)
  host.append(key)
  const point = new Vector3()
  const edge = ((ground.grid.side - 1) * ground.grid.spacing) / 2
  return (view: View, lens: XY | null, focus: CityLayer | null, w: number, h: number, occupied: LabelSlot[]) => {
    key.hidden = true
    if (!lens || view.mode !== 'lens' || w < 600 || h < 350) return
    let count = 0,
      showUnknown = false
    for (const { kind, row, first, undated } of rows) {
      const dated = view.installed === null || first <= view.installed
      row.hidden = !view.shown[kind] || (!dated && !undated)
      if (row.hidden) continue
      count++
      if (view.installed !== null && undated) showUnknown = true
      row.style.color = cssPictureColour(dated ? NETWORKS[kind].colour : undatedMainColour)
      row.style.opacity = isUnderground(focus) && focus !== kind ? '0.42' : '1'
    }
    unknown.hidden = !showUnknown
    if (showUnknown) count++
    if (!count) return
    // Reserve the 11-character water labels, swatch and padding without measuring the DOM on every frame.
    const height = 10 + count * 17,
      s = 124
    const basis = camera.matrixWorld.elements
    const [dx, dz] = [basis[0] * view.radius, basis[2] * view.radius]
    // Try the near and far arc on each side. Avoid moving through readouts.
    for (const side of [1, -1]) {
      for (const a of [0.35, 0, -0.45, 0.73, -0.79]) {
        const u = side * Math.cos(a),
          v = Math.sin(a)
        const at: XY = [lens[0] + u * dx - v * dz, lens[1] + u * dz + v * dx]
        if (Math.max(Math.abs(at[0]), Math.abs(at[1])) > edge) continue
        point.set(at[0], ground.surface(at), at[1]).project(camera)
        const x = ((point.x + 1) * w) / 2 + side * (s / 2 + 8),
          y = ((1 - point.y) * h) / 2
        if (
          point.z < 0 ||
          point.z > 1 ||
          x < s / 2 + 6 ||
          x > w - s / 2 - 6 ||
          y < height / 2 + 16 ||
          y > h - height / 2 - 16 ||
          panels.overlaps(x, y + height / 2, s, height) ||
          occupied.some((o) => Math.abs(o.x - x) < (s + o.s) / 2 + 18 && Math.abs(o.y - y - 12) < height / 2 + 24)
        )
          continue
        key.hidden = false
        key.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%)'
        occupied.push({ x, y: y + height / 2, s }, { x, y: y - height / 2, s })
        return
      }
    }
  }
}

/** A small set of real anchors avoids hundreds of HTML markers over the scene. */
export function lettering(
  host: HTMLElement,
  data: CityData,
  ground: Ground,
  camera: PerspectiveCamera,
  repaint: () => void,
) {
  const panels = panelBounds(host, repaint)
  const key = lensKey(host, data, ground, camera, panels)
  const rows = landmarks.flatMap((label) => {
    const index = data.buildings.findIndex((b) => b.name.split(' · ')[0] === label)
    const park = data.places.findIndex((b) => b.name === label)
    if (index < 0 && park < 0) return []
    const { at } = index < 0 ? data.places[park] : data.buildings[index]
    const height = index < 0 ? 0 : (data.buildings[index].height ?? 0)
    const node = document.createElement('span')
    node.className = 'city-label'
    node.textContent = label
    host.append(node)
    return [
      {
        node,
        p: new Vector3(at[0], ground.surface(at) + height + 3, at[1]),
        index,
        span: Math.min(180, label.length * 6.1 + 12),
      },
    ]
  })
  const chosen = document.createElement('span')
  chosen.className = 'city-label is-selected'
  host.append(chosen)
  return {
    draw(
      view: View,
      selected: Selection | null,
      w: number,
      h: number,
      current: CityData,
      lens: XY | null,
      focus: CityLayer | null,
    ) {
      const occupied: LabelSlot[] = []
      const place = (node: HTMLElement, point: Vector3, span: number, kind?: Selection['kind']) => {
        const p = point.clone().project(camera)
        const x = ((p.x + 1) * w) / 2,
          y = ((1 - p.y) * h) / 2
        // Match the side of the model drawn under the anchor. The record can
        // stay open while a slider movement hides its spot on the map.
        const earlier = current.archive && view.split !== null && x < (w * view.split) / 100
        if (
          (kind === 'archive' && !earlier) ||
          (kind === 'buildings' && earlier) ||
          p.z > 1 ||
          p.z < 0 ||
          x < span / 2 + 12 ||
          x > w - span / 2 - 12 ||
          y < 40 ||
          y > h - 45 ||
          panels.overlaps(x, y, span) ||
          occupied.some((o) => Math.abs(o.x - x) < (span + o.s) / 2 + 20 && Math.abs(o.y - y) < 46)
        ) {
          node.hidden = true
          return
        }
        occupied.push({ x, y, s: span })
        node.hidden = false
        node.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-100%)'
      }
      chosen.hidden = true
      if (selected && isShown(current, view, selected)) {
        const at = focusOf(current, selected)
        const height =
          selected.kind === 'archive'
            ? (current.archive![selected.index].height ?? 0)
            : selected.kind === 'buildings'
              ? (data.buildings[selected.index].height ?? 0)
              : selected.kind === 'main'
                ? -drawnDepth(data.mains[selected.index]).reduce((a, b) => (a + b) / 2)
                : 5
        const label =
          selected.kind === 'main' && view.installed !== null
            ? itemTitle(current, selected) + ' · ' + (current.mains[selected.index].year ?? 'No year')
            : itemTitle(current, selected)
        if (chosen.textContent !== label) chosen.textContent = label
        const base = selected.kind === 'main' ? meshHeight(ground.grid, ...at) : ground.surface(at)
        place(chosen, new Vector3(at[0], base + height, at[1]), Math.min(180, label.length * 6.1 + 14), selected.kind)
      }
      const reserved = occupied.length
      key(view, lens, focus, w, h, occupied)
      const max = (w < 600 ? 3 : 6) + occupied.length - reserved
      for (const { node, p, index, span } of rows) {
        const building = index < 0 ? null : data.buildings[index]
        if (
          !view.shown.places ||
          occupied.length >= max ||
          (building &&
            (!view.shown.buildings ||
              (view.through !== null && building.year !== null && building.year > view.through)))
        )
          node.hidden = true
        else place(node, p, span, building ? 'buildings' : 'places')
      }
    },
    dispose() {
      panels.dispose()
      host.replaceChildren()
    },
  }
}
