/** The same public floor data and instruction simplification as the two visitor clients. */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { stepMap } from './stepMap'
import { campus, worker } from './visitorNetwork.testing'

export const visitorMap = { ...campus, floors: ['B', '1', '2', '3', '4'] as typeof campus.floors }
export const visitorRouting = {
  worker,
  stepMap: stepMap(
    JSON.parse(gunzipSync(readFileSync(new URL('./campus-stats.bin', import.meta.url))).toString()),
    JSON.parse(readFileSync(new URL('./route-obstacles.json', import.meta.url), 'utf8')),
  ),
}
