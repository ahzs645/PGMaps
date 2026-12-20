/** Prince George Map 2 and frozen landscape estimates. See scripts/block-history/README.md.
 * No present-day layer, event outcome or scheduled disturbance enters these calculations.
 */
import { gunzipSync, strFromU8 } from 'fflate'
import { z } from 'zod'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '../plan'
import { publishedUnit } from '../observations'
import { oldForestUnit } from '../oldForest/units'

const ha = z.number().nonnegative()
const coverage = { total: ha.positive(), missing: ha }
const stock = z.object({
  ...coverage,
  age: z.union([z.literal(121), z.literal(141)]),
  base: ha,
  unknown: ha,
  old: ha,
  interior: ha,
})
const row = z.object({ ...coverage, stock: stock.nullable(), patches: z.tuple([ha, ha, ha, ha, ha]) })
const header = z.object({
  version: z.literal(1),
  x: z.number(),
  y: z.number(),
  resolution: z.number().positive(),
  width: z.int().positive().max(65535),
  height: z.int().positive().max(65535),
  keys: z.array(z.tuple([z.string(), z.string(), z.string()])).min(1),
  mapAvailable: z.iso.date(),
  editions: z.array(
    z.object({
      observed: z.iso.date(),
      available: z.iso.date(),
      sha256: z.string().length(64),
      rows: z.array(row),
    }),
  ),
})

export type LandscapeArchive = z.infer<typeof header> & { runs: DataView; offsets: Uint32Array }
export type FootprintRecord = { available: string; source: string }
const invalid = () => Error('The archived landscape map is incomplete. Reload the planner and try again.')

export function decodeLandscape(bytes: Uint8Array): LandscapeArchive {
  const data = gunzipSync(bytes)
  const size = new DataView(data.buffer, data.byteOffset, data.length).getUint32(0, true)
  const meta = header.parse(JSON.parse(strFromU8(data.subarray(4, size + 4))))
  for (const e of meta.editions) {
    if (e.observed > e.available || e.rows.length !== meta.keys.length) throw invalid()
    e.rows.forEach(({ stock: s, total, missing, patches }, i) => {
      const [district, unit] = meta.keys[i]
      if (missing > total || patches.reduce((a, b) => a + b, 0) > total - missing) throw invalid()
      if (
        s &&
        (oldForestUnit(district, unit)?.oldFromAge !== s.age ||
          s.interior > s.old ||
          s.old + s.unknown > s.base ||
          s.base + s.missing > s.total)
      )
        throw invalid()
    })
  }
  const runs = new DataView(data.buffer, data.byteOffset + 4 + size, data.length - 4 - size)
  const offsets = new Uint32Array(meta.height + 1)
  let pos = 0
  for (let y = 0; y < meta.height; y++) {
    let last = 0
    while (last < meta.width) {
      if (pos + 4 > runs.byteLength) throw invalid()
      const end = runs.getUint16(pos, true)
      if (end <= last || end > meta.width || runs.getUint16(pos + 2, true) > meta.keys.length) throw invalid()
      last = end
      pos += 4
    }
    offsets[y + 1] = pos
  }
  if (pos !== runs.byteLength) throw invalid()
  return { ...meta, runs, offsets }
}

/** Count centres on even/odd scan lines including holes and disjoint parts.
 * Half-open intervals assign a boundary centre just once. Code zero is outside.
 */
export function locateLandscape(map: LandscapeArchive, geometry: Shape) {
  const { x, y, resolution, height, runs, offsets } = map
  const cells = new Float64Array(map.keys.length + 1)
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const firstCentre = (v: number) => Math.ceil(v - 0.5)
  for (const polygon of polygons) {
    const crossings = new Map<number, number[]>()
    for (const ring of polygon) {
      const points = ring.map(([lng, lat]) => {
        const [east, north] = lngLatToAlbers(lng, lat)
        return [(east - x) / resolution, (y - north) / resolution]
      })
      for (let i = 1; i < points.length; i++) {
        const [a, b] = points[i - 1],
          [c, d] = points[i]
        const end = firstCentre(Math.max(b, d))
        for (let line = firstCentre(Math.min(b, d)); line < end; line++) {
          const hits = crossings.get(line) ?? []
          hits.push(a + ((line + 0.5 - b) * (c - a)) / (d - b))
          crossings.set(line, hits)
        }
      }
    }
    for (const [line, hits] of crossings) {
      hits.sort((a, b) => a - b)
      let pos = offsets[line]
      for (let i = 0; i + 1 < hits.length; i += 2) {
        const start = firstCentre(hits[i]),
          end = firstCentre(hits[i + 1])
        cells[0] += end - start
        if (line < 0 || line >= height) continue
        let left = Math.max(start, 0)
        while (left < end && pos < offsets[line + 1]) {
          const right = runs.getUint16(pos, true)
          const code = runs.getUint16(pos + 2, true)
          const count = Math.min(end, right) - left
          if (code && count > 0) {
            cells[code] += count
            cells[0] -= count
          }
          if (right >= end) break
          left = Math.max(left, right)
          pos += 4
        }
      }
    }
  }
  return { cells, resolution }
}

// Publication on 17 Dec 2020. Use the following day for date-only events.
export const boardAvailable = '2020-12-18'
export function editionOn(map: LandscapeArchive, date: string) {
  z.iso.date().parse(date)
  if (date < map.mapAvailable) return null
  return (
    map.editions
      .filter((e) => e.observed <= date && e.available <= date)
      .sort((a, b) => b.observed.localeCompare(a.observed) || b.available.localeCompare(a.available))[0] ?? null
  )
}

/** The selected shape is only a locator until the reviewer ties that shape to this event. */
export function landscapeOn(map: LandscapeArchive, geometry: Shape, date: string, footprint?: FootprintRecord) {
  const edition = editionOn(map, date)
  if (date < map.mapAvailable) return { kind: 'no-map' } as const
  if (
    footprint &&
    (footprint.available > date || !footprint.source.trim() || !z.iso.date().safeParse(footprint.available).success)
  )
    return { kind: 'late-footprint' } as const
  if (!edition && date < boardAvailable) return { kind: 'no-edition' } as const
  const { cells, resolution } = locateLandscape(map, geometry)
  const hits = map.keys.flatMap(([district, unit, ndu], i) => {
    if (!cells[i + 1]) return []
    const values = edition?.rows[i]
    const old = date >= boardAvailable ? oldForestUnit(district, unit)?.board2019 : null
    const young = date >= boardAvailable ? publishedUnit(district, ndu)?.observations.at(-1) : null
    return [
      {
        district,
        unit,
        ndu,
        cells: cells[i + 1],
        stock: values?.stock,
        patches: values?.patches,
        total: values?.total,
        missing: values?.missing,
        old,
        young,
      },
    ]
  })
  if (!hits.length) return { kind: cells[0] ? 'outside' : 'too-small' } as const
  const { observed, available, sha256 } = edition ?? {}
  return { kind: 'located', footprint, observed, available, sha256, resolution, outside: cells[0], hits } as const
}
