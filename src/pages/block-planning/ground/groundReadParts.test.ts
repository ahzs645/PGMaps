/**
 * A footprint of many parts read with its parts together (one MULTIPOLYGON a layer, several layers
 * at once) gives exactly the read it gives part by part, one layer after another, as every read was
 * made before 28 November 2026. The stand-in for DataBC answers each request from fixed records by
 * the rings in its filter, as GeoServer does: a record is sent when it meets any ring, a MULTIPOLYGON
 * meeting a record exactly when one of its rings does.
 */
import type { Geometry, MultiPolygon, Polygon, Position } from 'geojson'
import { describe, expect, it } from 'vitest'
import { GROUND_CATALOGUE, type Condition } from '@/lib/legal/groundInstruments'
import { groundOverlay } from '../oldForest/oldForest'
import { PER_PART, type Fetch } from '../wfsReads'
import { readGroundInstruments } from './groundRead'
import { CUT_BLOCK_LAYER, OPENING_LAYER, STANDARDS_UNIT_LAYER } from './precedent'
import { MAX_GROUND_FEATURES } from './record'

const ring = (west: number, south: number, east: number, north: number): Position[] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
]
const box = (west: number, south: number, east: number, north: number): Polygon => ({
  type: 'Polygon',
  coordinates: [ring(west, south, east, north)],
})

// Four parts in a row, and a fifth in the notch of the first, an L, touching it along an edge: the
// first four go in one read and the fifth in another (a MULTIPOLYGON's parts must not meet).
const L_PART: Position[] = [
  [-122.5, 54],
  [-122.49, 54],
  [-122.49, 54.004],
  [-122.496, 54.004],
  [-122.496, 54.01],
  [-122.5, 54.01],
  [-122.5, 54],
]
const FOOTPRINT: MultiPolygon = {
  type: 'MultiPolygon',
  coordinates: [
    [L_PART],
    ...[1, 2, 3].map((i) => box(-122.5 + i * 0.02, 54, -122.49 + i * 0.02, 54.01).coordinates),
    box(-122.496, 54.006, -122.491, 54.009).coordinates,
  ],
}

/** A record's properties meeting every condition, as `matches` reads them. */
function meeting(where: readonly Condition[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const c of where)
    out[c.field] = c.in ? c.in[0] : c.prefix ? `${c.prefix[0]}1` : c.atLeast !== undefined ? c.atLeast + 1 : 'OTHER'
  return out
}

type Row = { properties: Record<string, unknown>; geometry: Geometry | null }

/** The records every layer holds: some over one part, some over several, one far away, and the names a reader must cut. */
function records(): Record<string, Row[]> {
  const out: Record<string, Row[]> = {}
  for (const layer of GROUND_CATALOGUE.layers) {
    const first = GROUND_CATALOGUE.instruments.find((x) => x.layer === layer.id)
    const base = { ...(first ? meeting(first.where) : {}), CLIENT_NAME: 'A private person' }
    const row = (key: number, geometry: Geometry): Row => ({
      properties: { ...base, [layer.key]: key, OBJECTID: key },
      geometry,
    })
    if (layer.geometry === 'point') {
      // Each point inside its own part: tied counts, keys in no order of the parts.
      out[layer.typeName] = [
        row(3, { type: 'Point', coordinates: [-122.4925, 54.0075] }),
        row(1, { type: 'Point', coordinates: [-122.475, 54.005] }),
        row(4, { type: 'Point', coordinates: [-122.455, 54.005] }),
        row(2, { type: 'Point', coordinates: [-122.435, 54.005] }),
        row(5, { type: 'Point', coordinates: [-121, 55] }),
      ]
    } else if (layer.geometry === 'line') {
      out[layer.typeName] = [
        row(1, {
          type: 'LineString',
          coordinates: [
            [-122.44, 54.002],
            [-122.43, 54.002],
          ],
        }),
        row(2, {
          type: 'LineString',
          coordinates: [
            [-122.5, 54.002],
            [-122.47, 54.002],
          ],
        }),
      ]
    } else {
      out[layer.typeName] = [
        row(9, box(-122.505, 53.995, -122.465, 54.003)),
        row(3, box(-122.445, 54.002, -122.425, 54.02)),
        row(7, box(-122.4935, 54.0065, -122.4915, 54.0085)),
        row(5, box(-122.462, 54.004, -122.458, 54.006)),
        row(1, box(-121, 55, -120.9, 55.1)),
      ]
    }
  }
  out['pub:WHSE_ADMIN_BOUNDARIES.FADM_TSA_SV'] = [
    { properties: { TSA_NUMBER_DESCRIPTION: 'Prince George TSA' }, geometry: box(-123, 53, -122, 55) },
  ]
  out[OPENING_LAYER] = [10, 11, 12].map((id, i) => ({
    properties: { OPENING_ID: id, OPENING_CATEGORY_CODE: 'FTML', DISTURBANCE_START_DATE: `201${i}-06-01Z` },
    geometry: box(-122.5 + i * 0.03, 54.001, -122.49 + i * 0.03, 54.008),
  }))
  out[STANDARDS_UNIT_LAYER] = [
    { properties: { OPENING_ID: 11, STOCKING_STANDARD_UNIT_ID: 1, REGEN_OBLIGATION_IND: 'Y' }, geometry: null },
  ]
  out[CUT_BLOCK_LAYER] = [
    {
      properties: { CUT_BLOCK_SKEY: 70, SP_EXEMPT_IND: 'Y', CLIENT_NAME: 'A private person' },
      geometry: box(-122.47, 54.001, -122.46, 54.004),
    },
  ]
  return out
}

const boxOf = (coords: Position[]) => [
  Math.min(...coords.map((p) => p[0])),
  Math.min(...coords.map((p) => p[1])),
  Math.max(...coords.map((p) => p[0])),
  Math.max(...coords.map((p) => p[1])),
]
const allPositions = (g: Geometry): Position[] =>
  g.type === 'Point'
    ? [g.coordinates]
    : g.type === 'LineString' || g.type === 'MultiPoint'
      ? g.coordinates
      : g.type === 'Polygon' || g.type === 'MultiLineString'
        ? g.coordinates.flat()
        : g.type === 'MultiPolygon'
          ? g.coordinates.flat(2)
          : []
const meets = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/**
 * DataBC as GeoServer answers it: the records meeting any ring of the filter (by box: the same rule
 * for a POLYGON and a MULTIPOLYGON), less those its `NOT (key IN (…))` names, or those its
 * `OPENING_ID IN (…)` names for a join; sorted by `sortBy`, paged. `refuse` answers 504 to a
 * MULTIPOLYGON for the layers it names.
 */
function dataBc(held: Record<string, Row[]>, refuse: string[] = []) {
  const asked: { layer: string; together: boolean }[] = []
  const fetch: Fetch = async (_url, init) => {
    const body = new URLSearchParams(init?.body)
    const layer = body.get('typeNames') ?? ''
    const filter = body.get('CQL_FILTER') ?? ''
    const together = filter.includes('MULTIPOLYGON')
    asked.push({ layer, together })
    if (together && refuse.includes(layer)) return { ok: false, status: 504, json: async () => ({}) }
    const rings = [...filter.matchAll(/\(\(([-\d. ,]+)\)\)/g)].map((m) =>
      boxOf(m[1].split(',').map((p) => p.trim().split(' ').map(Number))),
    )
    const excluded = /NOT \((\w+) IN \(([^)]*)\)\)/.exec(filter)
    const joined = /^OPENING_ID IN \(([^)]*)\)/.exec(filter)
    const sortBy = body.get('sortBy') ?? ''
    const rows = (held[layer] ?? [])
      .filter((r) =>
        joined
          ? joined[1]
              .split(',')
              .map(Number)
              .includes(r.properties.OPENING_ID as number)
          : r.geometry !== null && rings.some((b) => meets(boxOf(allPositions(r.geometry!)), b)),
      )
      .filter(
        (r) =>
          !excluded ||
          !excluded[2]
            .split(',')
            .map(Number)
            .includes(r.properties[excluded[1]] as number),
      )
      .sort((a, b) => (a.properties[sortBy] as number) - (b.properties[sortBy] as number))
    const start = Number(body.get('startIndex') ?? 0)
    const features = rows.slice(start, start + Number(body.get('count') ?? 1000))
    return {
      ok: true,
      status: 200,
      json: async () => ({ type: 'FeatureCollection', features: structuredClone(features) }),
    }
  }
  return { fetch, asked }
}

const read = (fetch: Fetch, byPart: boolean) =>
  readGroundInstruments({
    footprint: FOOTPRINT,
    block: 'b',
    schedule: 's',
    shape: 'shape',
    signature: 'sig',
    fetch,
    overlay: groundOverlay,
    readOn: '2026-11-28',
    ...(byPart ? { grouping: PER_PART, concurrency: 1 } : {}),
  })

describe('a footprint of many parts read with its parts together', () => {
  it('gives the read it gives part by part, one layer after another, with fewer requests', async () => {
    const held = records()
    const before = dataBc(held)
    const after = dataBc(held)
    const byPart = await read(before.fetch, true)
    const together = await read(after.fetch, false)
    expect(together).toEqual(byPart)
    // The fixture reaches every kind of answer: area records on several parts, the notch part's own,
    // near points tied in their counts, a line, the pine layer through its gate, and precedent.
    expect(byPart.instruments.every((r) => r.status === 'read')).toBe(true)
    expect(byPart.instruments.filter((r) => r.features.length).length).toBeGreaterThan(20)
    // Four licences, one inside each of four parts: tied, so listed by key, however they were read.
    const water = byPart.instruments.find((r) => r.instrument === 'water-licence')!
    expect(water.features.map((f) => f.near)).toEqual(Array(4).fill({ metres: 100, insideCount: 1, nearCount: 1 }))
    expect(byPart.precedent?.status).toBe('read')
    expect(JSON.stringify(together)).not.toContain('A private person')
    // Part by part asks every layer once a part; together, twice (four parts and the notch's).
    const perLayer = (asked: { layer: string }[], layer: string) => asked.filter((a) => a.layer === layer).length
    const uwr = GROUND_CATALOGUE.layers.find((l) => l.id === 'uwr')!.typeName
    expect(perLayer(before.asked, uwr)).toBe(5)
    expect(perLayer(after.asked, uwr)).toBe(2)
    expect(after.asked.length).toBeLessThan(before.asked.length / 2)
  })

  it('reads part by part where the parts together stop at the cap, so the same records are kept', async () => {
    const held = records()
    const parcels = GROUND_CATALOGUE.layers.find((l) => l.id === 'private')!
    const base = held[parcels.typeName][0].properties
    // More parcels than a layer keeps, spread over the four parts in a row.
    held[parcels.typeName] = Array.from({ length: MAX_GROUND_FEATURES + 40 }, (_, i) => {
      const west = -122.5 + (i % 4) * 0.02 + 0.0005 + Math.floor(i / 4) * 0.00007
      return {
        properties: { ...base, [parcels.key]: 1000 - i },
        geometry: box(west, 54.0005, west + 0.00005, 54.0009),
      }
    })
    const before = dataBc(held)
    const after = dataBc(held)
    const byPart = await read(before.fetch, true)
    const together = await read(after.fetch, false)
    const private_ = (r: typeof byPart) => r.instruments.filter((x) => x.instrument.startsWith('private'))
    expect(private_(byPart).some((x) => x.status === 'truncated')).toBe(true)
    expect(together).toEqual(byPart)
    // The four parts together (stopped at the cap), the notch part's own POLYGON, then each part again.
    expect(after.asked.filter((a) => a.layer === parcels.typeName).map((a) => a.together)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ])
  })

  it('reads part by part where DataBC does not answer the parts together, and keeps the same answer', async () => {
    const held = records()
    const fdu = GROUND_CATALOGUE.layers.find((l) => l.id === 'fsp-fdu')!.typeName
    const byPart = await read(dataBc(held).fetch, true)
    const refused = dataBc(held, [fdu])
    expect(await read(refused.fetch, false)).toEqual(byPart)
    // The four parts together (refused), then each of the five parts.
    expect(refused.asked.filter((a) => a.layer === fdu).map((a) => a.together)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ])
  })
})
