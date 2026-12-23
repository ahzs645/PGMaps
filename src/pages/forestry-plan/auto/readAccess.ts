/**
 * Reads the roads, bridges and mills round a block and works out how its wood gets out (`access.ts`). Only boxes
 * are sent. Neighbouring blocks ask for the same boxes, so one visit reads each once.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import { readBridges, type Structure } from '@/lib/forestry/bridges'
import { readLogMills, type Mill } from '@/lib/forestry/mills'
import {
  readHaulRoads,
  readMillRoads,
  readRoadsNear,
  readRoadTenure,
  readWaterLines,
  type AtlasRoad,
} from '@/lib/forestry/roadAtlas'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { polygonParts } from '../../block-planning/crossings/geometry'
import { accessOf, accessPlan, around, roadNetwork, type AccessFacts, type RoadNetwork } from './access'

/** A gap longer than this is not a spur, and its water is left to the road's own design. */
const WATER_KM = 6

type Shape = GeoJSON.Polygon | GeoJSON.MultiPolygon

/** What one run of checks has read, so the next block in the same country reuses it. */
export function accessReader(fetch: Fetch) {
  const kept = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, read: () => Promise<T>): Promise<T> => {
    const held = kept.get(key) as Promise<T> | undefined
    if (held) return held
    const made = read()
    kept.set(key, made)
    // A read that failed is tried again by the next block.
    made.catch(() => kept.delete(key))
    return made
  }
  return async function read(block: Shape, signal?: AbortSignal): Promise<AccessFacts> {
    const mills = await once<Mill[]>('mills', () => readLogMills(fetch, signal))
    const { near, haul, towns, mills: follow } = accessPlan(block, mills)
    const far = Promise.all([
      once<AtlasRoad[]>('haul' + haul, () => readHaulRoads(haul, fetch, signal)),
      ...towns.map((box) => once<AtlasRoad[]>('town' + box, () => readMillRoads(box, fetch, signal))),
    ]).then((reads) => reads.flat())
    far.catch(() => {})
    // The way out is known without them, so a failed read costs only the load limits.
    const bridges = once<Structure[]>('bridges' + haul, () => readBridges(haul, fetch, signal)).catch(() => undefined)
    let facts: AccessFacts = { mills: [], roads: [] }
    for (const box of near) {
      const [roads, wide] = await Promise.all([
        once<AtlasRoad[]>('near' + box, () => readRoadsNear(box, fetch, signal)),
        far,
      ])
      const network = await once<RoadNetwork>(`net${box}|${haul}|${towns.join('|')}`, async () =>
        roadNetwork([...roads, ...wide]),
      )
      const structures = await bridges
      facts = accessOf(block, network, roads, follow, undefined, structures)
      if (!facts.road) continue
      // Water matters only where there is a gap to build across, and to the roads on this side of it.
      const reach = facts.road.metres / 1000
      if (reach > 0 && reach <= WATER_KM)
        try {
          const about = around(
            polygonParts(block).flatMap((rings) => rings[0]),
            reach + 1,
            0.02,
          )
          const water = await once('water' + about, () => readWaterLines(about, fetch, signal))
          facts = accessOf(block, network, roads, follow, water, structures)
        } catch {
          signal?.throwIfAborted()
        }
      break
    }
    for (const touch of [facts.road, facts.shorter?.road])
      if (touch)
        try {
          touch.tenure = (await readRoadTenure(touch.at, fetch, signal)) ?? null
        } catch {
          signal?.throwIfAborted()
        }
    return facts
  }
}
