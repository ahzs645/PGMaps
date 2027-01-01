/**
 * The ministry's register of bridges and large culverts on forest service roads, with the load each
 * is rated for. Roads under permits, public roads and private roads are not in it. DOM- and
 * network-free: `fetch` is passed in.
 */
import type { Box } from './roadAtlas'
import { wfsPages, type Fetch } from './wfsReads'

export interface Structure {
  /** The register's own name for it: the water it crosses, or its site number. */
  name: string
  culvert: boolean
  road?: string
  /** The gross vehicle weight it is rated for, in tonnes. Absent where none is recorded. */
  tonnes?: number
  /** Closed, barricaded or deactivated on the register. */
  closed?: true
  inspected?: number
  at: [number, number]
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
/** "Willow River" as the register prints it, or nothing where it says the name is not known. */
const known = (name?: string) => (name && !/^(?:unk|unknown|unnamed|n\/?a|none)\b/i.test(name) ? name : undefined)

export async function readBridges(box: Box, fetch: Fetch, signal?: AbortSignal): Promise<Structure[]> {
  const features = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_TENURE.RRI_BRIDGES_MAJOR_CULVERTS_SP',
    filter: `BBOX(SHAPE,${box.map((n) => n.toFixed(4)).join(',')},'EPSG:4326')`,
    propertyName:
      'SHAPE,CROSSING_SITE_ID,CROSSING_NAME,CROSSING_SITE_STATUS_DESC,CROSSING_SITE_TYPE_DESC,ROAD_SECT_NAME,CURRENT_LOAD_RATING,STRUCTURE_TYPE_CLASS_DESC,LAST_INSPECTION_DATE,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 5000,
  })
  return features.flatMap(({ geometry, properties: p }): Structure[] => {
    if (geometry?.type !== 'Point' || !/^crossing/i.test(text(p.CROSSING_SITE_TYPE_DESC) ?? '')) return []
    const road = text(p.ROAD_SECT_NAME)
    const inspected = Number(text(p.LAST_INSPECTION_DATE)?.slice(0, 4))
    return [
      {
        name: known(text(p.CROSSING_NAME)) ?? text(p.CROSSING_SITE_ID) ?? 'no name',
        culvert: /culvert/i.test(String(p.STRUCTURE_TYPE_CLASS_DESC)),
        ...(road ? { road } : {}),
        ...(typeof p.CURRENT_LOAD_RATING === 'number' ? { tonnes: p.CURRENT_LOAD_RATING } : {}),
        ...(/closed|deactivated|barricaded/i.test(String(p.CROSSING_SITE_STATUS_DESC))
          ? { closed: true as const }
          : {}),
        ...(inspected ? { inspected } : {}),
        at: [geometry.coordinates[0], geometry.coordinates[1]],
      },
    ]
  })
}
