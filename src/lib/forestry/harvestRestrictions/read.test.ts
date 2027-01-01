import { describe, expect, it } from 'vitest'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { readHarvestRestrictions, sourceFilter } from './read'
import { HARVEST_RESTRICTION_SOURCES, isWfsSource, type WfsSource } from './sources'

const X = 1_200_000
const Y = 1_000_000
/** A square in WGS84 built from BC Albers metres, so its area is known. */
const square = (x0: number, y0: number, x1: number, y1: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ].map(([x, y]) => albersToLngLat(X + x, Y + y)),
  ],
})

const only = (...aliases: string[]) => HARVEST_RESTRICTION_SOURCES.filter((s) => aliases.includes(s.alias))

/** A DataBC stand-in: answers each layer from `records`, and records what it was asked. */
function fakeDataBc(records: Record<string, GeoJSON.Feature[]>, failing: string[] = []) {
  const asked: { layer: string; filter: string; propertyName: string }[] = []
  const fetch: Fetch = async (_url, init) => {
    const body = new URLSearchParams(init?.body ?? '')
    const layer = body.get('typeNames')!.replace(/^pub:/, '')
    asked.push({ layer, filter: body.get('CQL_FILTER')!, propertyName: body.get('propertyName')! })
    if (failing.includes(layer)) return { ok: false, status: 504, json: async () => ({}) }
    const features = records[layer] ?? []
    const start = Number(body.get('startIndex'))
    return { ok: true, status: 200, json: async () => ({ features: features.slice(start, start + 1000) }) }
  }
  return { fetch, asked }
}

const feature = (id: string, geometry: GeoJSON.Polygon, properties: Record<string, unknown>): GeoJSON.Feature => ({
  type: 'Feature',
  id,
  geometry,
  properties,
})

describe('readHarvestRestrictions', () => {
  const footprint = square(0, 0, 100, 100)

  it('asks each source with its own query and the footprint, keeping only its name and key', async () => {
    const { fetch, asked } = fakeDataBc({})
    await readHarvestRestrictions({ footprint, fetch, readOn: '2026-12-20', sources: only('uwr_no_harvest') })
    expect(asked).toHaveLength(1)
    expect(asked[0].layer).toBe('WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP')
    expect(asked[0].filter).toMatch(
      /^\(TIMBER_HARVEST_CODE = 'NO HARVEST ZONE'\) AND INTERSECTS\(GEOMETRY,SRID=4326;POLYGON\(\(/,
    )
    expect(asked[0].propertyName).toBe('UWR_NUMBER,UNGULATE_WINTER_RANGE_ID,GEOMETRY')
    const plain = HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === 'park_national') as WfsSource
    expect(sourceFilter(plain, 'INTERSECTS(x)')).toBe('INTERSECTS(x)')
  })

  it('overlays what DataBC returns and lists the file sources as not read', async () => {
    const { fetch } = fakeDataBc({
      'WHSE_LAND_USE_PLANNING.RMP_OGMA_LEGAL_CURRENT_SVW': [
        feature('o.1', square(-20, -20, 50, 120), {
          LEGAL_OGMA_PROVID: 'PG-1',
          LEGAL_OGMA_INTERNAL_ID: 11,
          X: 'dropped',
        }),
      ],
      'WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY': [
        feature('v.1', square(0, 50, 200, 200), { PROJECT_NAME: 'Fraser', VLI_POLYGON_ID: 5 }),
      ],
    })
    const read = await readHarvestRestrictions({ footprint, fetch, readOn: '2026-12-20' })
    const ha = Object.fromEntries(read.summary.byClass.map((c) => [c.classRank, Math.round(c.ha * 1000) / 1000]))
    // The fake answers every VQO query with the same record, so it is under all five VQO entries:
    // the highest, Preservation (class 3), decides the top half outside the OGMA.
    expect(ha).toEqual({ 1: 0, 2: 0.5, 3: 0.25, 4: 0, 5: 0, 6: 0.25 })
    expect(read.summary.footprintHa).toBeCloseTo(1, 3)
    const ogma = read.summary.designations.find((d) => d.ref.alias === 'ogma_legal')!
    expect(ogma.ref).toMatchObject({ primaryKey: '11', name: 'PG-1' })
    expect(read.complete).toBe(true)
    expect(read.sources.filter((s) => s.status === 'not-read')).toHaveLength(7)
    expect(read.sources.filter((s) => s.status === 'read')).toHaveLength(41)
  })

  it('says a source DataBC did not answer was not read, never none, and the summary is incomplete', async () => {
    const { fetch } = fakeDataBc({}, ['WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW'])
    const read = await readHarvestRestrictions({
      footprint,
      fetch,
      readOn: '2026-12-20',
      sources: only('park_provincial', 'ogma_legal'),
    })
    expect(read.complete).toBe(false)
    expect(read.sources[0]).toMatchObject({ alias: 'park_provincial', status: 'failed' })
    expect(read.sources[1]).toEqual({ alias: 'ogma_legal', status: 'read', records: 0 })
  })

  it('marks a source past its cap as truncated', async () => {
    const many = Array.from({ length: 4 }, (_, i) =>
      feature(`o.${i}`, square(0, 0, 10, 10), { LEGAL_OGMA_INTERNAL_ID: i, LEGAL_OGMA_PROVID: `x${i}` }),
    )
    const { fetch } = fakeDataBc({ 'WHSE_LAND_USE_PLANNING.RMP_OGMA_LEGAL_CURRENT_SVW': many })
    const read = await readHarvestRestrictions({ footprint, fetch, readOn: 'd', sources: only('ogma_legal'), cap: 3 })
    expect(read.sources[0].status).toBe('truncated')
    expect(read.complete).toBe(false)
  })

  it('reports progress over the WFS sources', async () => {
    const { fetch } = fakeDataBc({})
    const seen: number[] = []
    await readHarvestRestrictions({ footprint, fetch, readOn: 'd', onProgress: (p) => seen.push(p.done) })
    expect(seen[0]).toBe(0)
    expect(seen.at(-1)).toBe(HARVEST_RESTRICTION_SOURCES.filter(isWfsSource).length)
  })
})
