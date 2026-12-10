import { describe, expect, it } from 'vitest'
import type { LineString, Polygon } from 'geojson'
import { groundOverlay } from '@/lib/geo/albersOverlay'
import { readGroundInstruments } from '@/lib/legal/ground/groundRead'
import { parseGroundRead, type GroundRead } from '@/lib/legal/ground/groundRecord'
import { parseGroundCatalogue } from '@/lib/legal/groundInstruments'
import { pitCatalogue, pitGroundLayers } from './ground'

const footprint: Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-121.571, 53.1],
      [-121.57, 53.1],
      [-121.57, 53.101],
      [-121.571, 53.101],
      [-121.571, 53.1],
    ],
  ],
}
function stream(id: number, latitude: number) {
  const geometry: LineString = {
    type: 'LineString',
    coordinates: [
      [-121.572, latitude],
      [-121.569, latitude],
    ],
  }
  return { type: 'Feature', properties: { LINEAR_FEATURE_ID: id, GNIS_NAME: 'Test stream' }, geometry }
}

describe('Wells footprint context', () => {
  it('validates the local catalogue and preserves parcel and tenure lookup scope', () => {
    const c = parseGroundCatalogue(pitCatalogue)
    expect(c.layers.find((l) => l.id === 'private')?.context).toBeTruthy()
    expect(c.instruments.map((i) => i.id)).toEqual(['mineral-placer-tenure', 'alr'])
    expect(c.layers.find((l) => l.id === 'tantalis')?.fields).toContain('TENURE_STAGE')
  })

  it('clips line context and keeps nearby-only measures distinct through a saved ground read', async () => {
    const rows = [stream(1, 53.1005), stream(2, 53.10119), stream(3, 53.1025)]
    const read = parseGroundRead(
      await readGroundInstruments({
        block: 'road',
        schedule: 'case',
        shape: 'road',
        signature: 'abc',
        footprint,
        overlay: groundOverlay,
        readOn: '2026-12-09',
        catalogue: pitCatalogue,
        withPrecedent: false,
        fetch: async (_url, init) => {
          const args = new URLSearchParams(init?.body)
          const name = args.get('typeNames')!
          if (name.includes('FWA_STREAM')) expect(args.get('propertyName')?.split(',')).toContain('GEOMETRY')
          return {
            ok: true,
            status: 200,
            json: async () => ({ type: 'FeatureCollection', features: name.includes('FWA_STREAM') ? rows : [] }),
          }
        },
      }),
    )
    const layer = read.context!.find((c) => c.layer === 'fwa-streams')!
    expect(layer.features).toHaveLength(2)
    const crosses = layer.features.find((f) => f.id === 'Stream segment 1')!.near!
    const nearby = layer.features.find((f) => f.id === 'Stream segment 2')!.near!
    expect(crosses.insideM).toBeGreaterThan(60)
    expect(nearby.insideM).toBe(0)
    expect(nearby.nearM).toBeGreaterThan(0)
    expect(layer.near!.insideM).toBeCloseTo(crosses.insideM!)
    expect(
      pitGroundLayers(read)
        .find((l) => l.title.includes('Freshwater'))
        ?.hits.find((h) => h.id === 'Stream segment 2')?.description,
    ).toContain('0 m inside the footprint')
  })

  it('leaves missing, failed and truncated municipality reads distinguishable from an empty completed lookup', () => {
    const layer = pitCatalogue.layers.find((l) => l.id === 'municipalities')!
    const empty: GroundRead = {
      block: 'pit',
      schedule: 'case',
      shape: 'pit',
      footprint: 'abc',
      readOn: '2026-12-09',
      footprintHa: 1,
      catalogue: '1.10.0',
      instruments: [],
    }
    const display = (read?: GroundRead) => pitGroundLayers(read).find((l) => l.url === layer.catalogue)!
    expect(display().status).toBe('Not checked')
    expect(display(empty).message).toMatch(/saved read/)
    for (const [status, word] of [
      ['failed', 'Lookup failed'],
      ['truncated', 'Partial results'],
      ['read', 'No mapped overlap'],
    ] as const) {
      const item = display({ ...empty, context: [{ layer: layer.id, status, features: [], coveredHa: 0 }] })
      expect(item.status).toBe(word)
    }
  })
})
