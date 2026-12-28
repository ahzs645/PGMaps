import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import type { MiniAppLayer } from './miniApp'
import { tileTrailDetails } from './trailDetails'
import {
  buildLoopSearch,
  maxError,
  reach,
  tooDense,
  metresPerMinute,
  type LoopLine,
  type Point,
  type LoopSearch,
} from './trailLoopGraph'
import type { TrailTiles } from './trailTiles'

export type { TrailLoop } from './trailLoopGraph'
export type TrailLoopGoal = { metres: number } | { minutes: number }
export const loopLimits = {
  distance: { min: 0.5, max: 12, step: 0.5, unit: 'km' },
  time: { min: 10, max: 180, step: 5, unit: 'min' },
}

export function loopMetres(goal: TrailLoopGoal) {
  // Equivalent slider stops (such as 15 minutes and 1 km) share a target.
  return 'metres' in goal ? goal.metres : Math.round(goal.minutes * metresPerMinute)
}

const excluded =
  /(?:^|[-_ ])(?:restricted|historic|heritage|canvec|archive|overview|alternatives|review|fsr|cycling|closed|planned|private|hidden)(?:$|[-_ ])/i

export function isLoopLayer(layer: MiniAppLayer) {
  return layer.geometry === 'line' && layer.hiking === true && !excluded.test(layer.id)
}

// Imported packages carry a snapshot, not a live access check. Skip unknown
// directional restrictions rather than guessing which end is permitted.
export function hikingDirection(p: VectorTileFeature['properties']) {
  const trail = tileTrailDetails(p.trail)
  if (p.trail && !trail) return
  if (
    trail?.route ||
    /chair lift|access road|cycleway|generalized overview/i.test(String(p.difficulty) + ' ' + p.quality_label)
  )
    return
  if (/\b(winter only|summer only|seasonal|private|closed)\b/i.test(String(p.name))) return
  if (p.activities && !/\b(hiking|hike|walking|walk|foot|trail running)\b/i.test(String(p.activities))) return
  if (
    /^(no|private|restricted|closed|permit|customers)$/i.test(String(p.access)) ||
    /^(no|private|restricted)$/i.test(String(p.foot))
  )
    return
  if (['closed', 'hidden', 'planned', 'restricted_access'].some((key) => /^(1|true|yes)$/i.test(String(p[key])))) return
  if (
    /\b(closed|restricted|planned|private|no hiking)\b/i.test([p.status, trail?.report, trail?.description].join(' '))
  )
    return
  const direction = String(trail?.direction || p.direction || p['oneway:foot'] || p.oneway || '').trim()
  if (/^(yes|true|1|one way|forward)$/i.test(direction)) return 1
  if (/^(-1|reverse|backward)$/i.test(direction)) return -1
  if (/^(no|false|0|both|both directions|two way)?$/i.test(direction)) return 0
}

function check(signal: AbortSignal) {
  if (signal.aborted) throw Error('Cancelled')
}

export function walkableLayers(layers: readonly string[]) {
  const ids = [...new Set(layers)].filter((id) => !excluded.test(id))
  if (!ids.length) throw Error('Show a hiking trail layer to plan a loop.')
  return ids
}

export type TileCell = [x: number, y: number]
/** What a stretch's tag (`layer:id`) stands for: enough to find the trail's packaged heights. */
export type TaggedTrail = { layer: string; id: number; length: number; details: unknown }

// One bounded reader per plan, counting every tile against one budget.
export function trailLineReader(
  tiles: TrailTiles,
  ids: readonly string[],
  z: number,
  signal: AbortSignal,
  maxVertices = 60000,
) {
  const size = 2 ** z
  const lines: LoopLine[] = []
  const trails = new Map<string, TaggedTrail>()
  let vertices = 0,
    features = 0,
    bytes = 0
  async function load(cells: readonly TileCell[]) {
    for (const [x, y] of cells) {
      check(signal)
      const tile = await tiles.archive.getZxy(z, x, y, signal)
      check(signal)
      if (!tile?.data.byteLength) continue
      bytes += tile.data.byteLength
      if (bytes > 8 * 1024 * 1024 || tile.data.byteLength > 2 * 1024 * 1024) throw Error(tooDense)
      const decoded = new VectorTile(new Pbf(new Uint8Array(tile.data)))
      // A clipped end in a tile buffer is not a real trail junction.
      const west = (x / size) * 360 - 180,
        east = ((x + 1) / size) * 360 - 180
      const latitude = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / size))) * 180) / Math.PI
      const south = latitude(y + 1),
        north = latitude(y)
      const clipped = ([lng, lat]: number[]) => lng <= west || lng >= east || lat <= south || lat >= north
      for (const id of ids) {
        const layer = decoded.layers[id]
        if (!layer) continue
        if ((features += layer.length) > 12000) throw Error(tooDense)
        for (let i = 0; i < layer.length; i++) {
          const feature = layer.feature(i)
          if (feature.type !== 2) continue
          const p = feature.properties
          const direction = hikingDirection(p)
          if (direction == null) continue
          const name = typeof p.name === 'string' ? p.name.trim().slice(0, 128) : ''
          const tag = feature.id && Number.isSafeInteger(feature.id) ? id + ':' + feature.id : undefined
          if (tag && !trails.has(tag))
            trails.set(tag, { layer: id, id: feature.id!, length: Number(p.length_m) || 0, details: p.trail })
          const geometry = feature.toGeoJSON(x, y, z).geometry
          const parts =
            geometry.type === 'LineString'
              ? [geometry.coordinates]
              : geometry.type === 'MultiLineString'
                ? geometry.coordinates
                : []
          for (const path of parts) {
            if ((vertices += path.length) > maxVertices) throw Error(tooDense)
            if (
              path.length < 2 ||
              !path.every(
                ([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 86,
              )
            )
              continue
            lines.push({
              path: path as Point[],
              name,
              direction,
              startClipped: clipped(path[0]),
              endClipped: clipped(path.at(-1)!),
              ...(tag ? { tag } : {}),
            })
          }
        }
      }
      // Native file reads can complete synchronously. Yield to input between tiles.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    check(signal)
  }
  return { lines, trails, load }
}

// Read the installed archive rather than visible tiles. Use one zoom throughout
// so buffered copies of a shared vertex agree even across tile boundaries.
export async function prepareLoopSearch(
  tiles: TrailTiles,
  layers: readonly string[],
  origin: Point,
  goal: TrailLoopGoal,
  signal: AbortSignal,
): Promise<LoopSearch> {
  check(signal)
  const { distance, time } = loopLimits
  const value = 'metres' in goal ? goal.metres / 1000 : goal.minutes
  const limits = 'metres' in goal ? distance : time
  if (!Number.isFinite(value) || value < limits.min || value > limits.max)
    throw Error(`Choose ${distance.min}–${distance.max} km or ${time.min}–${time.max} minutes.`)
  const target = loopMetres(goal)
  const [lon, lat] = origin
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 85)
    throw Error('Choose a starting point on the map.')
  const ids = walkableLayers(layers)

  const z = Math.max(tiles.minZoom, Math.min(tiles.maxZoom, 13))
  const size = 2 ** z
  const rad = (lat * Math.PI) / 180
  const cx = (lon / 360 + 0.5) * size,
    cy = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) * size) / 2
  const width = (40030174 * Math.cos(rad)) / size
  // Prepare for the whole slider range once. A different window on each
  // step can renumber edges or clip a required section out of the graph.
  const radius = (metres: number) => Math.min(2, ((metres * (1 + maxError)) / 2 + reach) / width)
  const largest = radius(Math.max(distance.max * 1000, time.max * metresPerMinute))
  const initial = radius(target)
  const near: TileCell[] = []
  const outer: TileCell[] = []
  for (let x = Math.max(0, Math.floor(cx - largest)); x <= Math.min(size - 1, Math.floor(cx + largest)); x++) {
    for (let y = Math.max(0, Math.floor(cy - largest)); y <= Math.min(size - 1, Math.floor(cy + largest)); y++) {
      const local = x + 1 > cx - initial && x <= cx + initial && y + 1 > cy - initial && y <= cy + initial
      const group = local ? near : outer
      group.push([x, y])
    }
  }

  const { lines, load } = trailLineReader(tiles, ids, z, signal)
  // Load the initial window first, counting every tile against one budget.
  // A very dense outer ring must not prevent an otherwise valid shorter walk.
  await load(near)
  const localCount = lines.length
  try {
    await load(outer)
    return buildLoopSearch(lines, origin, target)
  } catch (error) {
    if (!(error instanceof Error) || error.message !== tooDense || !outer.length) throw error
    return buildLoopSearch(lines.slice(0, localCount), origin, target)
  }
}
