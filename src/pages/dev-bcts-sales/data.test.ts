import { settled, testRegistry } from '@/lib/state/testing'
import { lastRead } from '@/lib/state/results'
import { salesAtom } from './state/schedule'
import { describe, expect, it, vi } from 'vitest'
import {
  blockCsv,
  byPeriod,
  filterBlocks,
  inView,
  initialFilters,
  loadLayer,
  missing,
  totals,
  type Block,
} from './data'

function block(id: number, fields: Partial<Block['properties']> = {}): Block {
  return {
    type: 'Feature',
    bbox: [0, 0, 4, 4],
    anchor: [1, 2],
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [4, 0],
          [0, 4],
          [0, 0],
        ],
      ],
    },
    properties: {
      OBJECTID: id,
      DIVI_SHORT_CODE: 'TPG',
      LICENCE_ID: 'TA1',
      BLOCK_ID: String(id),
      AUCTION_QUARTER: 'Q4',
      AUCTION_FISCAL: 2027,
      BLOCK_VOLUME: 2.25,
      FIELD_TEAM: 'Prince George',
      GEOGRAPHIC_LOCATION: 'Creek',
      LICN_CATEGORY_ID: 'A',
      SPECIES_COMPOSITION: null,
      LINC_CERT_LEVEL_ID: null,
      BLAL_MERCH_HA_AREA: null,
      AUCTION_STATUS: null,
      AUCTION_DATE: null,
      AUC_QUART_MONTH: null,
      YARDING_SYSTEM: null,
      SILVICULTURE_SYSTEM: null,
      PIECE_SIZE: null,
      ...fields,
    },
  }
}
const rows = [
  block(1),
  block(2, { BLOCK_VOLUME: 0 }),
  block(3, {
    LICENCE_ID: 'TA2',
    BLOCK_VOLUME: null,
    AUCTION_FISCAL: 2028,
    AUCTION_QUARTER: 'Q1',
    LICN_CATEGORY_ID: null,
  }),
  block(4, { DIVI_SHORT_CODE: 'TBA', AUCTION_FISCAL: 2028, BLOCK_VOLUME: 3 }),
]

describe('BCTS sales dashboard', () => {
  it('separates fiscal years, deduplicates licences per period and preserves zero and missing volumes', () => {
    expect(byPeriod(rows)).toMatchObject([
      { key: '2027 Q4', licences: 1, blocks: 2, volume: 2.25, unreported: 0 },
      { key: '2028 Q1', licences: 1, blocks: 1, volume: null, unreported: 1 },
      { key: '2028 Q4', licences: 1, blocks: 1, volume: 3, unreported: 0 },
    ])
    expect(totals(rows)).toEqual({ licences: 2, blocks: 4, volume: 5.25, unreported: 1 })
    expect(totals([rows[1]])).toMatchObject({ volume: 0 })
    expect(totals([block(5, { LICENCE_ID: null })]).licences).toBe(0)
  })
  it('uses OR within each selection and AND between selectors, independently of area navigation', () => {
    expect(
      filterBlocks(rows, {
        ...initialFilters,
        office: 'TPG',
        area: '500',
        search: ' cREek ',
        quarters: ['Q1', 'Q4'],
        categories: ['A', missing],
      }),
    ).toEqual(rows.slice(0, 3))
    expect(filterBlocks(rows, { ...initialFilters, fiscal: '2028', licence: 'TA1' })).toEqual([rows[3]])
    expect(filterBlocks(rows, { ...initialFilters, categories: [missing] })).toEqual([rows[2]])
  })
  it('intersects actual block geometry, avoiding false positives on bounding box corners', () => {
    expect(inView(rows, [3, 3, 5, 5])).toEqual([])
    expect(inView(rows, [1, 1, 1.5, 1.5])).toEqual(rows)
    expect(inView(rows, [1, -1, 1.1, 5])).toEqual(rows)
    expect(inView(rows, null)).toBe(rows)
  })
  it('exports quoted source values with UTC dates and formula protection', () => {
    const csv = blockCsv([
      block(1, { GEOGRAPHIC_LOCATION: '=test', SPECIES_COMPOSITION: 'A,B', AUCTION_DATE: Date.UTC(2027, 1, 1) }),
    ])
    expect(csv).toContain('"2027-02-01"')
    expect(csv).toContain('"A,B"')
    expect(csv).toContain("'=test")
    expect(csv).toContain('"2.25"')
  })
  it('honours transfer limits with stable pagination and keeps original block precision', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ type: 'FeatureCollection', features: [rows[0]], properties: { exceededTransferLimit: true } }),
      )
      .mockResolvedValueOnce(Response.json({ type: 'FeatureCollection', features: [rows[1]] }))
    expect(await loadLayer('blocks', new AbortController().signal, fetcher)).toEqual(rows.slice(0, 2))
    expect(fetcher.mock.calls[1][0]).toContain('resultOffset=1')
    expect(fetcher.mock.calls[0][0]).not.toContain('maxAllowableOffset')
  })
  it('places a multipart label on a real polygon even when the centre is in a gap', async () => {
    const parts = [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ]
    const geometry = { type: 'MultiPolygon', coordinates: [parts, [parts[0].map(([x, y]) => [x + 5, y])]] }
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json({ type: 'FeatureCollection', features: [{ ...rows[0], geometry }] }))
    const [result] = await loadLayer('blocks', new AbortController().signal, fetcher)
    expect(result.bbox).toEqual([0, 0, 6, 1])
    expect(result.anchor).toEqual([0.5, 0.5])
    expect(inView([result], [2, 0, 4, 1])).toEqual([])
  })
  it('rejects incomplete pages and HTTP 200 ArcGIS errors instead of showing empty totals', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ type: 'FeatureCollection', features: [rows[0], rows[0]] }))
      .mockResolvedValueOnce(Response.json({ error: { message: 'Layer not available' } }))
    const signal = new AbortController().signal
    await expect(loadLayer('blocks', signal, fetcher)).rejects.toThrow('overlapping')
    await expect(loadLayer('blocks', signal, fetcher)).rejects.toThrow('Layer not available')
  })
})

it('preserves the last dated schedule if a refresh fails', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ type: 'FeatureCollection', features: [rows[0]] }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  const registry = testRegistry({ fetch: fetcher, now: 1000 })
  const unmount = registry.mount(salesAtom)
  try {
    const first = lastRead(await settled(registry, salesAtom))
    expect(first.data?.loaded.getTime()).toBe(1000)
    expect(first.data?.rows).toHaveLength(1)
    registry.refresh(salesAtom)
    const failed = lastRead(await settled(registry, salesAtom))
    expect(failed.error).toContain('503')
    expect(failed.data).toBe(first.data)
  } finally {
    unmount()
    registry.dispose()
  }
})
