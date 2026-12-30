import type { CityData, XY } from './sceneData'
import {
  DEFAULT_VIEW,
  home,
  layerKeys,
  VIEW_LIMITS,
  type CityStart,
  type Pose,
  type Selection,
  type View,
} from './cityModel'
import { isShown } from './features'

function numbers(raw: string | null, n: number) {
  if (!raw) return null
  const list = raw.split(',')
  return list.length === n && list.every((s) => /^-?\d+(?:\.\d+)?$/.test(s) && Number.isFinite(Number(s)))
    ? list.map(Number)
    : null
}

const pair = (v: number[] | null, [x0, z0, x1, z1]: CityData['bounds']): XY | null =>
  v && v[0] >= x0 && v[0] <= x1 && v[1] >= z0 && v[1] <= z1 ? [v[0], v[1]] : null

function itemKey(data: CityData, { kind, index }: Selection) {
  if (kind === 'archive') return 'odb3-' + data.archive![index].id
  if (kind === 'buildings') return 'b-' + data.buildings[index].id
  if (kind === 'main') return data.mains[index].kind + '-' + data.mains[index].id
  return kind + '-' + index + '-' + data.asOf
}

export function itemFrom(data: CityData, id: string | null): Selection | null {
  if (!id) return null
  if (id.startsWith('odb3-')) {
    const index = data.archive?.findIndex((b) => 'odb3-' + b.id === id) ?? -1
    return index === -1 ? null : { kind: 'archive', index }
  }
  if (id.startsWith('b-')) {
    const index = data.buildings.findIndex((b) => 'b-' + b.id === id)
    return index === -1 ? null : { kind: 'buildings', index }
  }
  const n = data.mains.findIndex((m) => m.kind + '-' + m.id === id)
  if (n !== -1) return { kind: 'main', index: n }
  for (const kind of ['places', 'trees', 'parks', 'zones', 'roads', 'addresses', 'bikeways', 'flood'] as const) {
    if (!id.startsWith(kind + '-')) continue
    const index = Number(id.split('-')[1])
    if (
      Number.isInteger(index) &&
      index >= 0 &&
      index < (data[kind]?.length ?? 0) &&
      id === itemKey(data, { kind, index })
    )
      return { kind, index }
  }
  return null
}

/** This page shares the inspection, never a frozen copy of the readings. Reject invalid camera tuples as a whole. */
export function startFrom(data: CityData, query: URLSearchParams): CityStart {
  const range = (key: string, min: number, max: number) => {
    const n = numbers(query.get(key), 1)?.[0]
    return n !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : null
  }
  const mode = query.get('mode')
  const limited = VIEW_LIMITS
  const v = numbers(query.get('camera'), 5),
    at = pair(v, data.bounds)
  const camera =
    at &&
    v &&
    v[2] >= 0 &&
    v[2] <= 360 &&
    v[3] >= limited.minPitch &&
    v[3] <= limited.maxPitch &&
    v[4] >= limited.minZoom &&
    v[4] <= limited.maxZoom
      ? { at, bearing: v[2], pitch: v[3], distance: v[4] }
      : home
  const years = data.buildings.flatMap((b) => (b.year === null ? [] : [b.year]))
  const dates = data.mains.flatMap((m) => (m.year === null ? [] : [m.year]))
  const installed = range('installed', Math.min(...dates), Math.max(...dates))
  const files = data.completions?.records.map((r) => r.year) ?? []
  const completed = installed === null ? range('completed', Math.min(...files), Math.max(...files)) : null
  const buildings = installed === null && completed === null
  const through = buildings ? range('built', Math.min(...years), Math.max(...years)) : null
  const colourYears = buildings && years.length > 0 && (through !== null || query.get('colour') === 'year')
  const shown = { ...DEFAULT_VIEW.shown, completions: completed !== null }
  const layers = query.get('layers')?.split(',') ?? []
  if (
    layers.length &&
    ((layers.length === 1 && layers[0] === 'none') || layers.every((key) => layerKeys.some((k) => k === key)))
  ) {
    for (const key of layerKeys) shown[key] = layers.includes(key)
  }
  if (completed === null) shown.completions = false
  // A historical link must never fall back to requesting current permit locations.
  if (query.has('completed')) shown.permits = false
  const view: View = {
    mode:
      mode === 'overview' || mode === 'surface' || mode === 'lens'
        ? mode
        : installed !== null
          ? 'overview'
          : completed !== null
            ? 'surface'
            : 'lens',
    radius: range('r', limited.minRadius, limited.maxRadius) ?? DEFAULT_VIEW.radius,
    minute: range('light', 0, 1439),
    locked: pair(numbers(query.get('pin'), 2), data.bounds),
    through,
    installed,
    completed,
    split: buildings && !colourYears ? range('split', 0, 100) : null,
    colourYears,
    shown,
  }
  const selection = itemFrom(data, query.get('pick'))
  const lens = view.mode === 'lens' && !view.locked && pair(numbers(query.get('lens'), 2), data.bounds)
  return {
    view,
    camera,
    selection: selection && isShown(data, view, selection) ? selection : null,
    ...(lens && { lens }),
  }
}

const pack = (values: number[]) => values.map((v) => Number(v.toFixed(2))).join(',')
export function sharedView(data: CityData, camera: Pose, view: View, pick: Selection | null, lens?: XY) {
  const q = new URLSearchParams({
    view: 'city',
    mode: view.mode,
    camera: pack([...camera.at, (camera.bearing + 360) % 360, camera.pitch, camera.distance]),
  })
  if (view.radius !== DEFAULT_VIEW.radius) q.set('r', String(view.radius))
  if (view.locked) q.set('pin', pack(view.locked))
  else if (view.mode === 'lens' && lens && pack(lens) !== pack(camera.at)) q.set('lens', pack(lens))
  if (view.split !== null) q.set('split', String(view.split))
  if (view.minute !== null) q.set('light', String(view.minute))
  if (view.through !== null) q.set('built', String(view.through))
  if (view.installed !== null) q.set('installed', String(view.installed))
  if (view.completed !== null) q.set('completed', String(view.completed))
  if (view.colourYears) q.set('colour', 'year')
  if (view.completed !== null || layerKeys.some((key) => view.shown[key] !== DEFAULT_VIEW.shown[key]))
    q.set(
      'layers',
      layerKeys.filter((k) => view.shown[k] && (k !== 'permits' || view.completed === null)).join(',') || 'none',
    )
  if (pick && isShown(data, view, pick)) q.set('pick', itemKey(data, pick))
  return q
}
