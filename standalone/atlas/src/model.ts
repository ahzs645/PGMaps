export type Unit = 'money' | 'age' | 'year' | 'percent' | 'count' | 'density' | 'decimal'
type Place = [string, number, number]
export interface AtlasData {
  schema: 'linked-areas-v1'
  title: string
  areaLabel: string
  areaName: string
  source: string
  period: string
  attribution: string
  limitations: string
  startZoom?: number
  projection: [number, number, number, number]
  places: Place[]
  city: Place
  metrics: Metric[]
  initial: string[]
  features: Array<{ id: string; name: string; county: string; values: (number | null)[]; rings: number[][] }>
  roads: number[][][]
}
export type Metric = ReturnType<typeof metric> & { id: string; group: string }
export type AtlasModel = ReturnType<typeof prepareAtlas>
export type Point = { x: number; y: number }
export type Camera = Point & { zoom: number }
export type Frame = { w: number; h: number }
export const atlasZoom = { min: 0.65, max: 8, step: 1.25 } as const
export const home: Camera = { x: 0, y: 0, zoom: 1 }
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
// All data sources use a normalized local plane. Keep the geographic aspect ratio even on tall cards.
export function scale({ w, h }: Frame, zoom: number) {
  return Math.max(w / 3240, h / 3000) * zoom
}
export function bounds(cam: Camera, frame: Frame) {
  const zoom = clamp(cam.zoom, atlasZoom.min, atlasZoom.max)
  const s = scale(frame, zoom)
  const x = 3700 - frame.w / (2 * s),
    y = 3100 - frame.h / (2 * s)
  return { x: clamp(cam.x, -x, x), y: clamp(cam.y, -y, y), zoom }
}
export function screen(p: Point, cam: Camera, f: Frame) {
  const s = scale(f, cam.zoom)
  return { x: (p.x - cam.x) * s + f.w / 2, y: (p.y - cam.y) * s + f.h / 2 }
}
export function world(p: Point, cam: Camera, f: Frame) {
  const s = scale(f, cam.zoom)
  return { x: (p.x - f.w / 2) / s + cam.x, y: (p.y - f.h / 2) / s + cam.y }
}
// Drag and pinch share the same constraint. Keep anchor at the new finger or mouse position.
export function anchored(anchor: Point, p: Point, zoom: number, f: Frame) {
  const s = scale(f, clamp(zoom, atlasZoom.min, atlasZoom.max))
  return bounds({ x: anchor.x - (p.x - f.w / 2) / s, y: anchor.y - (p.y - f.h / 2) / s, zoom }, f)
}

export function metric(
  title: string,
  detail: string,
  table: string,
  lo: number,
  hi: number,
  colors: string,
  unit: Unit = 'percent',
) {
  const stops = colors.split(' ').map((c) => [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)))
  const ramp = Array.from({ length: 25 }, (_, i) => {
    const f = (i / 24) * (stops.length - 1),
      n = Math.min(stops.length - 2, Math.floor(f))
    return (
      '#' +
      stops[n]
        .map((a, k) =>
          Math.round(a + (stops[n + 1][k] - a) * (f - n))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  })
  return { title, detail, table, lo, hi, ramp, unit }
}
const decimal = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
export function format(m: Metric, v: number | null, short = false): string {
  if (v === null) return 'N/A'
  if (m.unit === 'percent') return (short ? v : v.toFixed(1)) + '%'
  if (m.unit === 'age') return (short ? v : v.toFixed(1)) + ' yrs'
  if (m.unit === 'count' || m.unit === 'density' || m.unit === 'decimal') {
    if (short && v >= 1000) return String(v / 1000) + 'k'
    const value = decimal.format(v)
    return value + (m.unit === 'density' && !short ? ' / km²' : '')
  }
  if (m.unit === 'year') return String(v)
  if (!short && m.table === 'B19013' && v === 250001) return '$250,000+'
  if (!short && m.table === 'B25077' && v === 9999) return '<$10,000'
  if (!short && m.table === 'B25064' && v === 3501) return '$3,500+'
  if (short && v >= 1000) return '$' + v / 1000 + 'k'
  return '$' + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}
export const bucket = (m: Metric, v: number | null) =>
  v === null ? -1 : Math.round(clamp((v - m.lo) / (m.hi - m.lo), 0, 1) * 24)
const line = (points: number[]) => 'M' + points.join(' ')
function shape(rings: number[][]) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const a of rings)
    for (let i = 0; i < a.length; i += 2) {
      l = Math.min(l, a[i])
      r = Math.max(r, a[i])
      t = Math.min(t, a[i + 1])
      b = Math.max(b, a[i + 1])
    }
  return { l, t, r, b }
}

export function selectedIndices(metrics: Metric[], ids: string[]) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 16 || new Set(ids).size !== ids.length)
    throw new Error('Choose between 1 and 16 different datasets.')
  return ids.map((id) => {
    const index = metrics.findIndex((m) => m.id === id)
    if (index < 0) throw new Error('Unknown dataset: ' + id)
    return index
  })
}
export function prepareAtlas(snapshot: AtlasData) {
  const { metrics, places, projection, features, roads: lines } = snapshot
  if (
    snapshot.schema !== 'linked-areas-v1' ||
    !features?.length ||
    !metrics?.length ||
    !places?.length ||
    !projection ||
    !lines
  )
    throw new Error('No map data is available.')
  if (
    projection.length !== 4 ||
    !projection.every(Number.isFinite) ||
    projection[2] <= 0 ||
    projection[3] <= 0 ||
    !Number.isFinite(snapshot.startZoom ?? 1) ||
    (snapshot.startZoom ?? 1) < 0.65 ||
    (snapshot.startZoom ?? 1) > 8 ||
    [snapshot.city, ...places].some((p) => !p || !p[0] || !Number.isFinite(p[1]) || !Number.isFinite(p[2]))
  )
    throw new Error('Invalid map coordinates.')
  if (
    new Set(metrics.map((m) => m.id)).size !== metrics.length ||
    metrics.some(
      (m) =>
        typeof m.id !== 'string' ||
        !/^[a-z0-9-]+$/.test(m.id) ||
        !m.title ||
        !m.group ||
        !m.detail ||
        !m.table ||
        !['money', 'age', 'year', 'percent', 'count', 'density', 'decimal'].includes(m.unit) ||
        !Number.isFinite(m.lo) ||
        !Number.isFinite(m.hi) ||
        m.lo >= m.hi ||
        m.ramp.length !== 25 ||
        m.ramp.some((color) => !/^#[0-9a-f]{6}$/i.test(color)),
    )
  )
    throw new Error('Dataset definitions are invalid.')
  const validLine = (p: number[]) => p.length >= 4 && p.length % 2 === 0 && p.every(Number.isFinite)
  if (
    new Set(features.map((a) => a.id)).size !== features.length ||
    features.some(
      (a) =>
        !a.id ||
        !a.rings.length ||
        !a.rings.every((r) => r.length >= 6 && validLine(r)) ||
        a.values.length !== metrics.length ||
        !a.values.every((v) => v === null || Number.isFinite(v)),
    ) ||
    lines.length !== 2 ||
    lines.some((group) => !group.every(validLine))
  )
    throw new Error('Geometry and dataset columns do not match.')
  const [lon0, lat0, kx, ky] = projection
  const project = (lon: number, lat: number) => ({ x: (lon - lon0) * kx, y: (lat0 - lat) * ky })
  const locationText = ({ x, y }: Point) => {
    const lat = lat0 - y / ky,
      lon = lon0 + x / kx
    return (
      Math.abs(lat).toFixed(4) +
      '° ' +
      (lat >= 0 ? 'N' : 'S') +
      ', ' +
      Math.abs(lon).toFixed(4) +
      '° ' +
      (lon >= 0 ? 'E' : 'W')
    )
  }
  const startPoint = project(places[0][1], places[0][2])
  const tracts = snapshot.features.map((a) => ({
    ...a,
    ...shape(a.rings),
    path: a.rings.map((p) => line(p) + 'Z').join(''),
  }))

  const roads = snapshot.roads.map((group) => group.map((p) => ({ ...shape([p]), path: line(p) })))
  function findTract({ x, y }: Point) {
    return tracts.find((a) => {
      if (a.l > x || a.r < x || a.t > y || a.b < y) return false
      let hit = false
      for (const p of a.rings)
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          const yi = p[i + 1],
            yj = p[j + 1]
          if (yi > y !== yj > y && x < ((p[j] - p[i]) * (y - yi)) / (yj - yi) + p[i]) hit = !hit
        }
      return hit
    })
  }
  function makeScene(cam: Camera, f: Frame) {
    const s = scale(f, cam.zoom)
    const width = f.w * 1.52,
      height = f.h * 1.52
    const left = cam.x - width / (2 * s),
      top = cam.y - height / (2 * s)
    const visible = (a: ReturnType<typeof shape>) =>
      a.l < left + width / s && a.r > left && a.t < top + height / s && a.b > top
    const areas = tracts.filter(visible)
    const paths = roads.map((group) =>
      group
        .filter(visible)
        .map((a) => a.path)
        .join(''),
    )
    const labels: { x: number; y: number; name: string; big: boolean }[] = []
    const add = (name: string, p: Point, big: boolean) => {
      const x = (p.x - left) * s,
        y = (p.y - top) * s
      // At rest, omit labels cut by a panel edge or hidden behind its readouts.
      const dx = x - (width - f.w) / 2,
        dy = y - (height - f.h) / 2,
        half = name.length * 3.2 + 4
      if (dx < half || dx > f.w - half || dy < 12 || dy > f.h - 12) return
      if ((dx < 132 + half && dy < 60) || (dx < 170 + half && dy > f.h - 38)) return
      if (dy < 38) return
      // Reserve the space near the initial marker for the city label.
      if (
        cam.zoom < 1.65 &&
        !big &&
        Math.abs(p.x - startPoint.x) * s < half + 14 &&
        Math.abs(p.y - startPoint.y) * s < 19
      )
        return
      if (labels.some((q) => Math.abs(q.y - y) < 32 && Math.abs(q.x - x) < (q.name.length + name.length) * 3.8 + 18))
        return
      labels.push({ x, y, name, big })
    }
    if (cam.zoom < 1.65) add(snapshot.city[0], project(snapshot.city[1], snapshot.city[2]), true)
    for (const [name, lon, lat] of places) add(name, project(lon, lat), false)
    return {
      metrics,
      cam,
      s,
      width,
      height,
      left,
      top,
      areas,
      paths,
      labels,
      outline: areas.map((a) => a.path).join(''),
    }
  }

  const defaults = selectedIndices(metrics, snapshot.initial)
  return { ...snapshot, tracts, findTract, project, locationText, startPoint, makeScene, defaults, selection: defaults }
}
export type Tract = AtlasModel['tracts'][number]
export type Scene = ReturnType<AtlasModel['makeScene']> & { light?: boolean }
export function fills(scene: Scene, index: number) {
  const m = scene.metrics[index],
    groups = new Map<number, string>()
  for (const a of scene.areas) {
    const k = bucket(m, a.values[index])
    groups.set(k, (groups.get(k) ?? '') + a.path)
  }
  return [...groups].map(([k, path]) => ({ path, color: m.ramp[k] ?? '#485261' }))
}

// Unknown or stale bookmarks fall back to the project defaults. Bad project
// definitions still fail validation so the host can offer a retry.
export function comparisonIndices(metrics: Metric[], defaults: number[], query?: string | null) {
  if (!query) return defaults
  try {
    return selectedIndices(metrics, query.split(','))
  } catch {
    return defaults
  }
}

export function prepareComparison(data: AtlasData, query: string | null) {
  const model = prepareAtlas(data)
  model.selection = comparisonIndices(model.metrics, model.defaults, query)
  return model
}

export function withDatasets(params: URLSearchParams, ids: string[], defaults: string[]) {
  const next = new URLSearchParams(params)
  if (ids.join(',') === defaults.join(',')) next.delete('datasets')
  else next.set('datasets', ids.join(','))
  return next
}
