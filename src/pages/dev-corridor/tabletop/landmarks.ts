import { alongSegment } from '@pgmaps/geo-toolkit/editing/segment'
import { pointInRing } from '@/lib/geo/pointInRing'
import { isMine, sampleAt, type Ground, type Mine, type Model, type NodeXY } from './catalogue'
import scenes from './grids/scenes.json'
import { surveyLineKey } from './surveyPlot'

export const layers = {
  water: { label: 'Waterways', color: '#53ceff' },
  road: { label: 'Roads', color: '#fff3cc' },
  service: { label: 'Service roads and tracks', color: '#ffc05a' },
  rail: { label: 'Rail', color: '#e6b1ff' },
  line: { label: 'Power lines', color: '#fb8da7' },
  belt: { label: 'Conveyors', color: '#fff366' },
  building: { label: 'Building outlines', color: '#8cffce' },
}
export const slopeRamp = ['#28515d', '#57afa9', '#ddd58c', '#ec945e', '#c45264']
export type LayerKey = keyof typeof layers
export const keys = Object.keys(layers) as LayerKey[]
export interface Way {
  id: number
  name: string
  layer: LayerKey
  paths: NodeXY[][]
  completeRing?: boolean
}
export interface SiteMap {
  site: Mine
  epsg: number
  west: number
  north: number
  step: number
  retrieved: string
  features: Way[]
}
type Frame = Pick<Ground, 'site' | 'west' | 'north' | 'epsg' | 'step' | 'columns' | 'rows'>
export const frame = ({ site, west, north, epsg, step, columns, rows }: Ground): Frame => ({
  site,
  west,
  north,
  epsg,
  step,
  columns,
  rows,
})
export function checkedMap(grid: Frame, map: SiteMap) {
  if (
    map.site !== grid.site ||
    map.epsg !== grid.epsg ||
    map.west !== grid.west ||
    map.north !== grid.north ||
    map.step !== grid.step ||
    !map.features.length ||
    !map.features.every(
      (way) =>
        Object.hasOwn(layers, way.layer) &&
        way.paths.length &&
        way.paths.every(
          (path) =>
            path.length >= 2 && path.every(([x, y]) => x >= 0 && y >= 0 && x <= grid.columns - 1 && y <= grid.rows - 1),
        ),
    )
  ) {
    throw new Error('The local map does not match this terrain.')
  }
  return map
}

export const sceneDate = (item: string) => {
  const date = item.split('_')[2]
  return date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6)
}
export const photos = (site: Mine) => scenes[site]
export type Surface = 'elevation' | 'slope' | 'earlier' | 'later' | 'surveys' | 'bedrock'
export const photoId = (site: Mine, surface: Surface) =>
  surface === 'earlier' ? scenes[site][0] : surface === 'later' ? scenes[site][1] : null
export const satelliteNotice = 'Contains modified Copernicus Sentinel data 2019, 2024 and 2025.'

// The IDs pick ways in independent OSM extracts. Descriptions distinguish unnamed features.
const stops: Record<Mine, [number, string?][]> = {
  gibraltar: [[42470999], [1117936076, 'Conveyor'], [1253456186]],
  highland: [[256797285], [136942839], [97729059]],
  fording: [[1150801548], [101006764], [502711448, 'Power line']],
  milligan: [
    [593433155, 'Central service road'],
    [593383919, 'Eastern service road'],
    [593433156, 'Western service road'],
  ],
  willow: [[97510805], [404662164], [97509929]],
}
/** What the trucks are, wherever they can be switched on. */
export const truckNote =
  'Not a live feed. The routes are worked out from the terrain, and the trucks are drawn large and sped up.'

export interface Display {
  surface: Surface
  layers: LayerKey[]
  focus: string
  /** Only the paired Milligan survey can display a signed difference. */
  difference?: boolean
  /** The illustrated haul trucks, when the link says: the site view has them unless it says no. */
  trucks?: boolean
  /** One-based in a link and the picker. The first part is implicit. */
  part?: number
}
export function selectedPart(map: SiteMap | null | undefined, focus: string, part?: number) {
  if (!map || !part || !Number.isInteger(part) || part < 2) return undefined
  const id = focus.replace(/^way-/, '')
  const named = stops[map.site].some(([n]) => String(n) === id)
  if (focus !== (named ? id : 'way-' + id)) return undefined
  const way = map.features.find((item) => String(item.id) === id)
  return way && part <= way.paths.length ? part : undefined
}
export function readDisplay(id: Model, params: { get(key: string): string | null }, map?: SiteMap | null): Display {
  if (!isMine(id)) return { surface: 'elevation', layers: [], focus: '' }
  const surface = params.get('surface')
  const active = params.get('layers')?.split(',') ?? []
  const focus = params.get('focus')
  if (id === 'milligan' && surface === 'surveys') {
    return {
      surface,
      layers: keys.filter((key) => active.includes(key)),
      focus: surveyLineKey(focus),
      difference: params.get('difference') === '1',
    }
  }
  const display: Display = {
    surface:
      surface === 'slope' || surface === 'earlier' || surface === 'later' || surface === 'bedrock'
        ? surface
        : 'elevation',
    layers: keys.filter((key) => active.includes(key)),
    focus:
      focus &&
      (focus === 'low' ||
        focus === 'high' ||
        focus === 'record' ||
        (focus === 'whole' && params.get('site') === '1') ||
        (surface === 'bedrock' && /^unit-[1-9]\d{0,11}$/.test(focus)) ||
        stops[id].some(([n]) => String(n) === focus) ||
        (active.some((key) => Object.hasOwn(layers, key)) && /^way-[1-9]\d{0,11}$/.test(focus)))
        ? focus
        : '',
  }
  const trucks = params.get('trucks')
  if (trucks === '1' || trucks === '0') display.trucks = trucks === '1'
  const raw = params.get('part')
  const part = raw && /^[1-9]\d{0,2}$/.test(raw) && map?.site === id && selectedPart(map, display.focus, Number(raw))
  if (part) display.part = part
  return display
}

export interface Viewpoint {
  key: string
  label: string
  at: NodeXY
  way?: Way
}
/** A shortened viewpoint link may omit the layer list. Treat it like
 * choosing the viewpoint from the menu and reveal the named feature. */
export function visibleFocus(display: Display, target?: Viewpoint): Display {
  const layer = target?.way?.layer
  if (!layer || target?.key !== display.focus || display.layers.includes(layer)) return display
  return { ...display, layers: [...display.layers, layer] }
}

/** A shared section must move the camera and the selection to the same fragment. */
export function partPoint(grid: Ground, path: NodeXY[]) {
  const k = Math.floor(path.length / 2)
  const mid: NodeXY = [(path[k - 1][0] + path[k][0]) / 2, (path[k - 1][1] + path[k][1]) / 2]
  return sampleAt(grid, mid) !== null ? mid : (path.find((p) => sampleAt(grid, p) !== null) ?? mid)
}

export function viewpoints(grid: Ground, map: SiteMap | null): Viewpoint[] {
  const result: Viewpoint[] = []
  for (const [key, h] of [
    ['low', grid.low],
    ['high', grid.high],
  ] as const) {
    const i = grid.dm.indexOf(Math.round(h * 10))
    result.push({
      key,
      label: (key === 'low' ? 'Lowest' : 'Highest') + ' point · ' + h.toFixed(1) + ' m',
      at: [i % grid.columns, Math.floor(i / grid.columns)],
    })
  }
  for (const [id, description] of stops[grid.site]) {
    const way = map?.features.find((w) => w.id === id)
    if (!way) continue
    // Start near the middle of a clipped path. Skip any vertex without surveyed ground.
    for (const path of way.paths) {
      const middle = Math.floor(path.length / 2)
      const at = [...path.slice(middle), ...path.slice(0, middle).reverse()].find((p) => sampleAt(grid, p) !== null)
      if (!at) continue
      result.push({
        key: String(id),
        label: way.name ? wayLabel(way, map) : description || layers[way.layer].label,
        at,
        way,
      })
      break
    }
  }
  return result
}

const names: Record<LayerKey, string> = {
  water: 'Waterway',
  road: 'Road',
  service: 'Road or track',
  rail: 'Rail',
  line: 'Power line',
  belt: 'Conveyor',
  building: 'Building',
}
export function wayLabel(way: Way, map?: SiteMap | null) {
  if (!way.name) return names[way.layer] + ' · ' + way.id
  const repeated = map?.features.some((other) => way.id !== other.id && way.name === other.name)
  return repeated ? way.name + ' · ' + way.id : way.name
}

/** Keep the short list for a first visit. A visible layer also exposes its individual
 * features for keyboard selection, including ones too narrow to target on a phone. */
export function allViewpoints(grid: Ground, map: SiteMap | null) {
  const choices = viewpoints(grid, map)
  if (!map) return choices
  const featured = new Set(choices.map((item) => item.way?.id))
  for (const way of map.features) {
    if (featured.has(way.id)) continue
    choices.push({ key: 'way-' + way.id, at: partPoint(grid, way.paths[0]), way, label: wayLabel(way, map) })
  }
  return choices
}

export function insideBuilding(at: NodeXY, way: Way) {
  return (
    way.layer === 'building' && way.completeRing && way.paths.length === 1 && pointInRing(at[0], at[1], way.paths[0])
  )
}

/** A click inside a verified building selects the outline. Otherwise match within two grid cells. */
export function nearby(at: NodeXY, map: SiteMap, active: LayerKey[]) {
  let best = 2
  let match: Way | undefined
  for (const way of map.features) {
    if (!active.includes(way.layer)) continue
    if (insideBuilding(at, way)) return way
    for (const path of way.paths)
      for (let i = 1; i < path.length; i++) {
        const { away } = alongSegment(at, path[i - 1], path[i])
        if (away <= best) {
          best = away
          match = way
        }
      }
  }
  return match
}
