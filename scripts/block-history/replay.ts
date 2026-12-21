/** Local batch companion to the planner. See README.md for the event GeoJSON contract. */
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { decodeLandscape, landscapeOn } from '../../src/pages/block-planning/review/landscapeArchive'
import { phases } from '../../src/pages/block-planning/review/history'

const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
const ring = z
  .array(point)
  .min(4)
  .refine((points) => points[0].every((x, i) => x === points.at(-1)![i]), 'Unclosed ring')
const polygon = z.array(ring).min(1)
const record = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    block: z.string().trim().min(1),
    phase: z.enum(phases),
    date: z.iso.date().nullable(),
    eventSource: z.string().trim().min(1).nullable(),
    footprint: z.object({ source: z.string().trim().min(1), available: z.iso.date() }).nullable(),
  }),
  geometry: z
    .discriminatedUnion('type', [
      z.object({ type: z.literal('Polygon'), coordinates: polygon }),
      z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).min(1) }),
    ])
    .nullable(),
})
if (!process.argv[2]) throw Error('Supply an event FeatureCollection file.')
const map = decodeLandscape(
  readFileSync(new URL('../../packages/legal-rules/observations/pg-history.bin', import.meta.url)),
)
const input = z
  .object({ type: z.literal('FeatureCollection'), features: z.array(record) })
  .parse(JSON.parse(readFileSync(process.argv[2], 'utf8')))
for (const { properties, geometry } of input.features) {
  const { date, eventSource, footprint } = properties
  const result =
    !date || !eventSource
      ? { kind: 'undated-event' }
      : !geometry || !footprint
        ? { kind: 'missing-footprint' }
        : landscapeOn(map, geometry, date, footprint)
  console.log(JSON.stringify({ ...properties, result }))
}
