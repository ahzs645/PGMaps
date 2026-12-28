import { strFromU8 } from 'fflate'
import { buildHill, type HillRawBundle } from '@hart-ski-hill/loader'
import { joinWinterHill } from '@/pages/dev-ski-hills/joinWinterHill'
import type { SkiItem } from '@/pages/dev-ski-hills/skiHill'

/** Load just the five inputs the shared router needs. No rendering data,
 * texture decode or DOM component is needed to find a route. */
export async function plannerHill(items: SkiItem[], read: (name: string) => Promise<Uint8Array>) {
  const json = async (name: string) => JSON.parse(strFromU8(await read('ride/' + name)))
  const meta: HillRawBundle['meta'] = await json('hill.json')
  const [grid, runsGeo, liftsGeo, boundaryGeo] = await Promise.all([
    read('ride/' + meta.terrain.file),
    json(meta.runs.file),
    json(meta.lifts.file),
    meta.boundary && json(meta.boundary.file),
  ])
  return joinWinterHill(buildHill({ meta, terrainBuffer: grid.slice().buffer, runsGeo, liftsGeo, boundaryGeo }), items)
}
