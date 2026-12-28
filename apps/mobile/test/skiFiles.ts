import { hillSources } from '../../../scripts/ski-hills/build-field-files.mjs'
import type { SkiId } from '../src/ski/catalogue'
import { skiDestinations } from '@/pages/dev-ski-hills/skiDestinations'
import type { SkiHill } from '@/pages/dev-ski-hills/skiHill'

const read = new Map<SkiId, Record<string, Uint8Array>>()
/** A hill's files as the site publishes them, by the names the app asks for (without the elevation archive). */
export function hillFiles(id: SkiId): Record<string, Uint8Array> {
  let files = read.get(id)
  if (!files) {
    files = hillSources(id, skiDestinations[id].ride.package) as Record<string, Uint8Array>
    read.set(id, files)
  }
  return files
}
export const readHillFile = (id: SkiId) => async (name: string) => {
  const bytes = hillFiles(id)[name]
  if (!bytes) throw Error('Missing ' + name)
  return new Uint8Array(bytes)
}
export function hillContent(id: SkiId) {
  const files = hillFiles(id)
  const json = (name: string) => JSON.parse(new TextDecoder().decode(files[name]))
  return {
    data: json('map.json') as SkiHill,
    report: files['report.json'] ? json('report.json') : null,
    surroundings: ['forest', 'roads', 'buildings'].map((name) => json('ride/' + name + '.geojson')),
    credits: json('ride/hill.json').attribution,
  }
}
