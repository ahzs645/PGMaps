import { strFromU8 } from 'fflate'
import type { RunReport } from '@/pages/dev-ski-hills/runReport'
import { hillItems, type SkiHill } from '@/pages/dev-ski-hills/skiHill'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'

export type HillCredit = { id: string; name: string; data: string; licence: string; url: string }
/** What the trail map draws, read from the hill's files. */
export type HillContent = {
  data: SkiHill
  report: RunReport | null
  /** Woods, roads and buildings. */
  surroundings: GeoJSON.FeatureCollection[]
  credits: HillCredit[]
}

export async function readHill(
  names: Record<string, unknown>,
  read: (name: string) => Promise<Uint8Array>,
): Promise<HillContent> {
  const json = async (name: string) => JSON.parse(strFromU8(await read(name)))
  const [data, report, meta, ...surroundings] = await Promise.all([
    json('map.json'),
    names['report.json'] ? json('report.json') : null,
    json('ride/hill.json'),
    ...['forest', 'roads', 'buildings'].map((name) => json('ride/' + name + '.geojson')),
  ])
  return { data, report, surroundings, credits: meta.attribution }
}

export function trails(id: SkiId, { data, report }: Pick<HillContent, 'data' | 'report'>) {
  const destination = skiDestinations[id]
  return { data, report, destination, items: hillItems(data, destination.name) }
}
