/**
 * Which ground the road reads (`RoadProject.ground`; guide `detail-dem.md`, **Ground the road reads**):
 * the project's terrain, the regional DEM, or both, the finer first or in the order the person listed
 * them. Where the first has no cell the next answers, so a road that runs off an imported tile keeps
 * its sections and quantities, read from coarser ground that this module names wherever it is used.
 *
 * Absent, the road reads its terrain alone and every figure is as it was: `groundSource` hands back
 * the terrain's own source, so nothing downstream sees a new object. The layers are never merged into
 * one grid (that is the contour fill's `fillBeyondContours`): each keeps its own cells, and each point
 * is read from the first layer that has ground there. DOM-free and network-free: the regional DEM is
 * loaded by the caller.
 */
import { demResolutionMeters } from '@/lib/forestry/terrain/terrain'
import { LOCAL_PLANE_EPSG } from '@/lib/geo/projectedCrs'
import type { Coordinate, TerrainMetadata, TerrainSource } from './types'

export type GroundLayerId = 'terrain' | 'regional'
export const GROUND_LAYER_IDS: readonly GroundLayerId[] = ['terrain', 'regional']

export interface GroundChoice {
  /** Every layer, in the order listed (the first is read first when `priority` is `listed`). */
  order: GroundLayerId[]
  /** The layers read, at least one. */
  read: GroundLayerId[]
  /** Where two read layers both have ground: the one with finer cells, or the one listed first. */
  priority: 'finer' | 'listed'
}

/** The road reads its terrain alone: the choice of a project with none stored. */
export const TERRAIN_ONLY: GroundChoice = { order: ['terrain', 'regional'], read: ['terrain'], priority: 'finer' }

/** Each layer as a sentence names it. */
export const GROUND_LAYER_NAMES: Record<GroundLayerId, string> = {
  terrain: 'the terrain',
  regional: 'the regional DEM',
}

/** The regional DEM's zoom (`loadRegionalTerrain`), for its cell size before it has loaded. */
export const REGIONAL_GROUND_ZOOM = 12
/** Past the roads, the regional DEM is read this far, so a section's batter does not run off it. */
export const REGIONAL_GROUND_MARGIN_M = 300

const isLayer = (value: unknown): value is GroundLayerId => value === 'terrain' || value === 'regional'

/** A stored choice, checked; throws on one that is not a choice. */
export function parseGroundChoice(raw: unknown): GroundChoice {
  if (!raw || typeof raw !== 'object') throw Error('The ground choice must be an object.')
  const r = raw as Record<string, unknown>
  const list = (value: unknown, name: string) => {
    if (!Array.isArray(value) || !value.every(isLayer) || new Set(value).size !== value.length)
      throw Error(`The ground choice's ${name} must list terrain and regional at most once each.`)
    return value as GroundLayerId[]
  }
  const listed = list(r.order, 'order')
  // Every layer has a place in the order, so one turned on later goes back where it was listed.
  const order = [...listed, ...GROUND_LAYER_IDS.filter((id) => !listed.includes(id))]
  const read = list(r.read, 'read layers')
  if (!read.length) throw Error('The ground choice must read at least one layer.')
  if (r.priority !== 'finer' && r.priority !== 'listed') throw Error('The ground priority must be finer or listed.')
  return { order, read: order.filter((id) => read.includes(id)), priority: r.priority }
}

/** The choice as the project stores it: nothing for the terrain alone, so such a project's file is as it was. */
export function storedGround(choice: GroundChoice): GroundChoice | undefined {
  return readsTerrainOnly(choice) ? undefined : choice
}

/** Whether the choice is the terrain alone, as a project with none stored reads. */
export function readsTerrainOnly(choice: GroundChoice | undefined): boolean {
  return !choice || (choice.read.length === 1 && choice.read[0] === 'terrain')
}

/**
 * Why this terrain cannot be read beside the regional DEM, or null when it can: the regional DEM is the
 * terrain already, a synthetic terrain has no place on the earth, and the flat plane none yet.
 */
export function regionalGroundUnavailable(terrain: Pick<TerrainMetadata, 'kind' | 'epsg'>): string | null {
  if (terrain.kind === 'regional') return 'The terrain is the regional DEM already.'
  if (terrain.kind === 'demo') return 'The training terrain is made up: it has no place in the regional DEM.'
  if (terrain.epsg === LOCAL_PLANE_EPSG)
    return 'A project on the flat plane has no place on the map until it is placed.'
  return null
}

/** The choice the analysis applies: the stored one, or the terrain alone where the regional DEM cannot be read. */
export function effectiveGround(
  choice: GroundChoice | undefined,
  terrain: Pick<TerrainMetadata, 'kind' | 'epsg'>,
): GroundChoice {
  if (!choice || regionalGroundUnavailable(terrain)) return TERRAIN_ONLY
  return choice
}

/** The regional DEM's cell size at a latitude, about 22 m in northern BC. */
export function regionalCellM(latitude: number): number {
  return demResolutionMeters(latitude, REGIONAL_GROUND_ZOOM)
}

/**
 * The read layers in the order they are asked: by cell size (finer first, an unknown size last, ties
 * as listed) or as listed.
 */
export function readingOrder(choice: GroundChoice, cellM: Partial<Record<GroundLayerId, number>>): GroundLayerId[] {
  const read = choice.order.filter((id) => choice.read.includes(id))
  if (choice.priority === 'listed') return read
  const size = (id: GroundLayerId) => {
    const value = cellM[id]
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : Infinity
  }
  return read
    .map((id, index) => ({ id, index }))
    .sort((a, b) => size(a.id) - size(b.id) || a.index - b.index)
    .map(({ id }) => id)
}

export interface GroundLayer {
  id: GroundLayerId
  source: TerrainSource
}

/** Ground read from several layers: each point from the first that has a value there. */
export interface LayeredGround extends TerrainSource {
  readonly layers: readonly GroundLayerId[]
  /** The layer the ground at this point comes from, or null where none has ground. */
  layerAt(lon: number, lat: number): GroundLayerId | null
}

export function isLayeredGround(source: TerrainSource): source is LayeredGround {
  return typeof (source as Partial<LayeredGround>).layerAt === 'function'
}

/**
 * The source the analysis reads. One layer is that layer's own source, unchanged (the terrain alone
 * reads exactly as before); several are asked in turn. A layer whose source is not loaded yet is left
 * out, and with none the terrain's own is used.
 */
export function groundSource(layers: readonly (GroundLayer | null)[], terrain: TerrainSource): TerrainSource {
  const present = layers.filter((layer): layer is GroundLayer => !!layer)
  if (!present.length) return terrain
  if (present.length === 1) return present[0].source
  const layerAt = (lon: number, lat: number): GroundLayerId | null => {
    for (const layer of present) if (Number.isFinite(layer.source.elevationAt(lon, lat))) return layer.id
    return null
  }
  const layered: LayeredGround = {
    layers: present.map((layer) => layer.id),
    layerAt,
    elevationAt(lon: number, lat: number) {
      for (const layer of present) {
        const z = layer.source.elevationAt(lon, lat)
        if (Number.isFinite(z)) return z
      }
      return Number.NaN
    },
  }
  return layered
}

/** A stretch of road read from one layer, in chainage. */
export interface GroundStretch {
  layer: GroundLayerId
  start: number
  end: number
}

/**
 * Where along the road each layer gives the ground at the centreline: runs of stations read from the
 * same layer, split halfway between two stations read from different ones. A station's layer is the
 * first in `order` that has its ground: the terrain where its own source has a value there, the regional
 * DEM wherever the station's ground is known otherwise. This needs only the terrain's source, so Review,
 * the report and the profile say the same without the regional DEM loaded. A station with no ground
 * belongs to no stretch, and with the terrain read alone there is nothing to say: the list is empty.
 */
export function groundStretches(
  stations: readonly { chainage: number; coordinate: Coordinate; groundElevation: number | null }[],
  order: readonly GroundLayerId[],
  terrain: TerrainSource | null,
): GroundStretch[] {
  if (!order.includes('regional') || stations.length < 2) return []
  const layerOf = (s: (typeof stations)[number]): GroundLayerId | null => {
    if (s.groundElevation === null || !Number.isFinite(s.groundElevation)) return null
    for (const id of order) {
      if (id === 'regional') return id
      if (terrain && Number.isFinite(terrain.elevationAt(s.coordinate[0], s.coordinate[1]))) return id
    }
    return null
  }
  const layers = stations.map(layerOf)
  const stretches: GroundStretch[] = []
  layers.forEach((layer, i) => {
    if (!layer) return
    const before = stations[i - 1],
      after = stations[i + 1]
    const start = before && layers[i - 1] ? (before.chainage + stations[i].chainage) / 2 : stations[i].chainage
    const end = after && layers[i + 1] ? (stations[i].chainage + after.chainage) / 2 : stations[i].chainage
    const last = stretches.at(-1)
    if (last && last.layer === layer && layers[i - 1] === layer) last.end = end
    else stretches.push({ layer, start, end })
  })
  return stretches.filter((stretch) => stretch.end > stretch.start)
}

/** Where the ground passes from the terrain to the regional DEM, and the step between them there. */
export interface GroundJoin {
  /** The chainage of the join, halfway between the stations either side. */
  chainage: number
  /** The regional DEM less the terrain at the last station the terrain gives, in metres. */
  stepM: number
}

/**
 * The joins between the terrain and the regional DEM along the road (`groundStretches`), each with the
 * step between the two surfaces at the terrain's last station: neither is moved to meet the other, so
 * the profile says how far apart they are where it changes from one to the other. A join whose step
 * cannot be read (no regional cell there) is left out.
 */
export function groundJoins(
  stretches: readonly GroundStretch[],
  stations: readonly { chainage: number; coordinate: Coordinate }[],
  terrain: TerrainSource,
  regional: TerrainSource,
): GroundJoin[] {
  const joins: GroundJoin[] = []
  for (let i = 1; i < stretches.length; i++) {
    const before = stretches[i - 1],
      after = stretches[i]
    if (before.layer === after.layer || before.end !== after.start) continue
    // The terrain's station nearest the join, on the terrain's side of it.
    const terrainSide = before.layer === 'terrain' ? before : after
    const candidates = stations.filter((s) => s.chainage >= terrainSide.start && s.chainage <= terrainSide.end)
    const station = before.layer === 'terrain' ? candidates.at(-1) : candidates[0]
    if (!station) continue
    const [lon, lat] = station.coordinate
    const stepM = regional.elevationAt(lon, lat) - terrain.elevationAt(lon, lat)
    if (Number.isFinite(stepM)) joins.push({ chainage: before.end, stepM })
  }
  return joins
}

/** The share of the road's length each layer gives, from `groundStretches`, in percent of `lengthM`. */
export function groundShares(
  stretches: readonly GroundStretch[],
  lengthM: number,
): Partial<Record<GroundLayerId, number>> {
  const shares: Partial<Record<GroundLayerId, number>> = {}
  if (!(lengthM > 0)) return shares
  for (const { layer, start, end } of stretches) shares[layer] = (shares[layer] ?? 0) + ((end - start) / lengthM) * 100
  return shares
}

/** The geographic box round some points, `marginM` wider each way, or null with none. */
export function regionalBox(points: readonly Coordinate[], marginM: number): [number, number, number, number] | null {
  const finite = points.filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat))
  if (!finite.length) return null
  const lons = finite.map((p) => p[0]),
    lats = finite.map((p) => p[1])
  const south = Math.min(...lats),
    north = Math.max(...lats)
  const dLat = marginM / 111_320
  const dLon = marginM / (111_320 * Math.max(0.05, Math.cos((((south + north) / 2) * Math.PI) / 180)))
  return [Math.min(...lons) - dLon, south - dLat, Math.max(...lons) + dLon, north + dLat]
}

/** Whether a box holds another. */
export function boxHolds(outer: readonly number[], inner: readonly number[]): boolean {
  return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3]
}

/** A short sentence for the choice, as Review and the notice say it. */
export function groundChoiceText(choice: GroundChoice, names: Record<GroundLayerId, string>): string {
  const read = choice.order.filter((id) => choice.read.includes(id))
  if (read.length === 1) return `Reads ${names[read[0]]} only`
  return choice.priority === 'finer'
    ? `Reads ${read.map((id) => names[id]).join(' and ')}, the finer cells first`
    : `Reads ${read.map((id) => names[id]).join(', then ')}`
}
