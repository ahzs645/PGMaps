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
// Exclusions follow OLD_FOREST_EXCLUDED_KINDS for the footprint, treed land and harvest.
const coverage = { total: ha.positive(), missing: ha, excluded: z.tuple([ha, ha, ha, ha]), unresolved: ha }
const tenure = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('agreements'),
    observed: z.iso.date(),
    available: z.iso.date(),
    shift: z.union([z.literal(6), z.literal(9)]),
  }),
  z.object({ source: z.literal('ownership'), observed: z.iso.date(), available: z.iso.date(), shift: z.literal(12) }),
])

const sum = (areas: number[]) => areas.reduce((a, b) => a + b, 0)
const stockAreas = {
  old: ha,
  interior: ha,
  removedOld: ha,
  removedInterior: ha,
}
const stock = z.object({
  ...coverage,
  age: z.union([z.literal(121), z.literal(141)]),
  base: ha,
  unknown: ha,
  ...stockAreas,
})
const patches = z.tuple([ha, ha, ha, ha, ha])
const effects = z.object({
  stock: z.object(stockAreas).nullable(),
  patches,
  added: z.tuple([ha, ha, ha]),
  excluded: coverage.excluded,
  unresolved: ha,
})
const row = z.object({ ...coverage, stock: stock.nullable(), patches, effects })
const dated = { observed: z.iso.date(), available: z.iso.date() }
const capture = z.string().regex(/^\d{14}$/)
const parcels = z.object({ ...dated, capture, shift: z.int().min(21).max(23) })
const perimeter = z.object({ ...dated, capture, year: z.int().min(2018).max(2023) })
const severity = z.object({
  ...dated,
  year: z.union([z.literal(2023), z.literal(2024)]),
  sha256: z.string().length(64),
})
const header = z.object({
  version: z.literal(3),
  perimeters: z.array(perimeter),
  locations: z.array(z.int().min(0).max(65535)).min(1).max(65536),
  signals: z
    .array(
      z
        .int()
        .min(0)
        .max(2 ** 34 - 1),
    )
    .min(1)
    .max(65536),
  x: z.number(),
  y: z.number(),
  resolution: z.number().positive(),
  width: z.int().positive().max(65535),
  height: z.int().positive().max(65535),
  keys: z
    .array(z.tuple([z.string(), z.string(), z.string()]))
    .min(1)
    .max(63),
  mapAvailable: z.iso.date(),
  editions: z.array(
    z.object({
      observed: z.iso.date(),
      available: z.iso.date(),
      sha256: z.string().length(64),
      since: z.iso.date(),
      tenure,
      parcels: parcels.nullable(),
      severity: z.array(severity),
      rows: z.array(row),
    }),
  ),
})

export type LandscapeArchive = z.infer<typeof header> & { runs: DataView; offsets: Uint32Array }
type Edition = LandscapeArchive['editions'][number]
const known = (source: { observed: string; available: string }, date: string) =>
  source.observed <= source.available && source.available <= date
function eligible(e: Edition, date: string) {
  return (
    e.since <= date &&
    known(e, date) &&
    known(e.tenure, date) &&
    (!e.parcels || known(e.parcels, date)) &&
    e.severity.every((s) => known(s, date))
  )
}
const stride = 2
export type FootprintRecord = { available: string; source: string }
const invalid = () => Error('The archived landscape map is incomplete. Reload the planner and try again.')

export function decodeLandscape(bytes: Uint8Array): LandscapeArchive {
  const data = gunzipSync(bytes)
  const size = new DataView(data.buffer, data.byteOffset, data.length).getUint32(0, true)
  const meta = header.parse(JSON.parse(strFromU8(data.subarray(4, size + 4))))
  if (meta.signals[0] !== 0 || meta.perimeters.some((p) => !known(p, p.available))) throw invalid()
  for (const bits of meta.signals) {
    for (let shift = 0; shift < 21; shift += 3) if (((bits >>> shift) & 7) > 4) throw invalid()
  }
  for (const e of meta.editions) {
    if (
      !eligible(e, e.since) ||
      e.rows.length !== meta.keys.length ||
      Number(e.observed.slice(0, 4)) < 2018 ||
      Number(e.observed.slice(0, 4)) > 2024 ||
      (e.tenure.source === 'agreements') !== !!e.parcels
    )
      throw invalid()
    e.rows.forEach(({ stock: s, total, missing, patches, excluded, unresolved, effects: f }, i) => {
      const [district, unit] = meta.keys[i]
      if (unresolved > sum(patches) || sum(patches) + sum(excluded) + missing > total) throw invalid()
      if (
        f.unresolved > sum(f.patches) ||
        sum(f.patches) + sum(f.excluded) + missing > total ||
        sum(patches) + sum(f.added) !== sum(f.patches) ||
        !!f.stock !== !!s ||
        (!e.severity.length && f.added[2]) ||
        (s &&
          f.stock &&
          (f.stock.old > s.old ||
            f.stock.interior > s.interior ||
            f.stock.interior > f.stock.old ||
            f.stock.removedOld > s.removedOld ||
            f.stock.removedInterior > f.stock.removedOld))
      )
        throw invalid()
      if (
        s &&
        (oldForestUnit(district, unit)?.oldFromAge !== s.age ||
          s.interior > s.old ||
          s.old + s.unknown > s.base ||
          s.unresolved > s.base ||
          s.removedInterior > s.removedOld ||
          s.removedOld > sum(s.excluded) ||
          s.base + sum(s.excluded) + s.missing > s.total)
      )
        throw invalid()
    })
  }
  const runs = new DataView(data.buffer, data.byteOffset + 4 + size, data.length - 4 - size)
  if (meta.locations.length !== meta.signals.length || runs.byteLength % 4) throw invalid()
  // Six low bits locate the unit, then three bits per dated land mask.
  // The two early masks store only tree farm (2) or unchecked (0).
  const agreementBits = (0b101 << 6) | (0b101 << 9)
  for (const code of meta.locations) {
    if ((code & 63) > meta.keys.length || (code && !(code & 63)) || code >> 12 > 5 || code & agreementBits)
      throw invalid()
  }
  // Two equal columns of uint16. Turn lengths into exclusive end columns
  // in place, leaving the dictionary indices in the second half untouched.
  const offsets = new Uint32Array(meta.height + 1)
  const half = runs.byteLength / 2
  let pos = 0
  for (let y = 0; y < meta.height; y++) {
    let last = 0
    while (last < meta.width) {
      if (pos + stride > half) throw invalid()
      const end = last + runs.getUint16(pos, true)
      if (runs.getUint16(half + pos, true) >= meta.locations.length || end <= last || end > meta.width) throw invalid()
      runs.setUint16(pos, end, true)
      last = end
      pos += stride
    }
    offsets[y + 1] = pos
  }
  if (pos !== half) throw invalid()
  return { ...meta, runs, offsets }
}

/** Count centres on even/odd scan lines including holes and disjoint parts.
 * Half-open intervals assign a boundary centre just once. Code zero is outside.
 */
export function locateLandscape(map: LandscapeArchive, geometry: Shape, date?: string) {
  const edition = date ? editionOn(map, date) : null
  const land = new Float64Array(6)
  const inventory = new Float64Array(5)
  const inventoryShift = edition ? 3 * (Number(edition.observed.slice(0, 4)) - 2018) : 0
  const perimeters = date && edition ? map.perimeters.filter((p) => known(p, date)).map((p) => ({ ...p, ha: 0 })) : []
  const ratings = (edition?.severity ?? []).map((s) => ({ ...s, low: 0, medium: 0, high: 0 }))
  const cellHa = map.resolution ** 2 / 10000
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
          const ref = runs.getUint16(runs.byteLength / 2 + pos, true)
          const packed = map.locations[ref]
          const code = packed & 63
          const count = Math.min(end, right) - left
          if (code && count > 0) {
            cells[code] += count
            cells[0] -= count
            if (edition) {
              const bits = map.signals[ref]
              const parcel = edition.parcels && (bits >>> edition.parcels.shift) & 1
              land[parcel ? 1 : (packed >>> edition.tenure.shift) & 7] += count
              const ha = count * cellHa
              inventory[(bits >>> inventoryShift) & 7] += ha
              for (const fire of ratings) {
                const level = (bits >>> (24 + 2 * (fire.year - 2023))) & 3
                if (level === 3) fire.high += ha
                if (level === 2) fire.medium += ha
                if (level === 1) fire.low += ha
              }
              // Bits 28–33 cross the 32-bit bitwise operator limit.
              const years = Math.floor(bits / 2 ** 28)
              for (const fire of perimeters) if (years & (1 << (fire.year - 2018))) fire.ha += ha
            }
          }
          if (right >= end) break
          left = Math.max(left, right)
          pos += stride
        }
      }
    }
  }
  const areas = land.map((count) => (count * resolution ** 2) / 10000)
  const disturbance = edition && {
    burn: inventory[1] + inventory[3],
    other: inventory[2] + inventory[4],
    youngBurn: inventory[1],
    youngOther: inventory[2],
    perimeters,
    severity: ratings,
  }
  return { cells, resolution, excluded: Array.from(areas.slice(1, 5)), unresolved: areas[5], disturbance, edition }
}

// Publication on 17 Dec 2020. Use the following day for date-only events.
export const boardAvailable = '2020-12-18'
export function editionOn(map: LandscapeArchive, date: string) {
  z.iso.date().parse(date)
  if (date < map.mapAvailable) return null
  return map.editions.filter((e) => eligible(e, date)).sort((a, b) => b.since.localeCompare(a.since))[0] ?? null
}

/** The selected shape is only a locator until the reviewer ties that shape to this event. */
export function landscapeOn(map: LandscapeArchive, geometry: Shape, date: string, footprint?: FootprintRecord) {
  z.iso.date().parse(date)
  if (date < map.mapAvailable) return { kind: 'no-map' } as const
  if (
    footprint &&
    (footprint.available > date || !footprint.source.trim() || !z.iso.date().safeParse(footprint.available).success)
  )
    return { kind: 'late-footprint' } as const
  const { cells, resolution, excluded, unresolved, disturbance, edition } = locateLandscape(map, geometry, date)
  if (!edition && date < boardAvailable) return { kind: 'no-edition' } as const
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
        effects: values?.effects,
        patches: values?.patches,
        excluded: values?.excluded,
        unresolved: values?.unresolved,
        total: values?.total,
        missing: values?.missing,
        old,
        young,
      },
    ]
  })
  if (!hits.length) return { kind: cells[0] ? 'outside' : 'too-small' } as const
  const { observed, available, sha256 } = edition ?? {}
  const land = edition && {
    source: edition.tenure.source,
    parcels: edition.parcels,
    observed: edition.tenure.observed,
    available: edition.tenure.available,
    excluded,
    unresolved,
    sampled: ((cells[0] + hits.reduce((total, h) => total + h.cells, 0)) * resolution ** 2) / 10000,
  }
  return {
    kind: 'located',
    land,
    disturbance,
    footprint,
    observed,
    available,
    sha256,
    resolution,
    outside: cells[0],
    hits,
  } as const
}
