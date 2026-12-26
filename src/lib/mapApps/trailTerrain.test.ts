import { describe, expect, it, vi } from 'vitest'
import { indexReader, miniMapDifficulty, searchMiniMap, type MiniMapRow } from './miniMapIndex'
import { miniMapColour, miniMapLineLabel } from './miniMapStyle'
import { trailSummary } from './trailDetails'
import { hikingScale } from './trailRatings'
import {
  lookupTerrain,
  terrainGroups,
  terrainProfile,
  terrainRows,
  terrainSamples,
  terrainTarget,
  withTerrain,
} from './trailTerrain'
import type { MiniAppManifest } from './miniApp'

const layer = { id: 'paths', geometry: 'line' as const, label: 'Paths', color: '#aaaaaa', count: 1, visible: true }
const manifest: MiniAppManifest = {
  format: 'pgmaps-minimap-v2',
  id: 'test',
  title: 'Test',
  description: '',
  attribution: '',
  bounds: [-123, 53, -122, 54],
  layers: [layer],
}
const row: MiniMapRow & { trail: NonNullable<MiniMapRow['trail']> } = {
  id: 7,
  layer: 'paths',
  name: 'Lake',
  region: '',
  difficulty: 'Advanced',
  activities: 'Hiking',
  source: 'Example',
  quality: '',
  bounds: manifest.bounds,
  lengthM: 360,
  trail: { at: [-122, 53] },
}
const target = { id: 7, layer: 'paths', length: 360 }
const line: GeoJSON.Feature<GeoJSON.LineString> = {
  type: 'Feature',
  id: 7,
  properties: {},
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122, 53],
      [-122, 53.0001],
      [-122, 53.00324],
    ],
  },
}
describe('Mini map terrain estimates', () => {
  it('uses the entire line, samples equal distances and sends one bounded coordinate request', async () => {
    const read = vi.fn(async () => ({ elevation: [840, 837, 832, 837, 829] }))
    const hit = await lookupTerrain({ ...target, lines: async () => [line, line] }, read, new AbortController().signal)
    expect(read).toHaveBeenCalledExactlyOnceWith(
      'https://api.open-meteo.com/v1/elevation?latitude=53.0000,53.0008,53.0016,53.0024,53.0032&longitude=-122.0000,-122.0000,-122.0000,-122.0000,-122.0000',
    )
    expect(hit).toMatchObject({ climb: 5, descent: 16, id: 7 })
    const cache = new Map([[7, hit]])
    expect(terrainTarget(row, cache)).toBeUndefined()
    const enriched = withTerrain(row, cache)
    expect(trailSummary(enriched).facts[0]).toEqual(['Est. hiking effort', 'Easiest', hikingScale[0].color])
    expect(trailSummary(enriched, true).stats[1]).toEqual(['Est. climb', '16 m'])
    expect(row.trail.climb).toBeUndefined()
    const rows = terrainRows([row], cache)
    expect(searchMiniMap(rows, 'Lake easiest hiking')).toHaveLength(1)
    expect(searchMiniMap(rows, 'Advanced')).toHaveLength(0)
    expect(miniMapDifficulty(rows[0])).toContain('Easiest')
    expect(withTerrain({ ...row, layer: 'other' }, cache).trail).toBe(row.trail)
    const groups = terrainGroups(undefined, cache)
    expect(miniMapColour(layer, groups)).toEqual([
      'match',
      ['to-string', ['id']],
      ['7'],
      hikingScale[0].color,
      layer.color,
    ])
    expect(miniMapLineLabel(layer, groups).paint['text-color']).toEqual(miniMapColour(layer, groups))
  })
  it('keeps recorded ratings and estimates in a single layer without modifying the archive groups', async () => {
    const scan = indexReader(manifest)
    await scan.read(
      JSON.stringify([
        9,
        'paths',
        'Ridge',
        -123,
        53,
        -122,
        54,
        '',
        '',
        'Advanced',
        '',
        10000,
        '',
        { at: [-122.5, 53.5], climb: 600 },
      ]),
    )
    const base = scan.finish()
    const hit = terrainProfile(target, { elevation: [5, 25] }, 2)
    const updated = terrainGroups(base, new Map([[7, hit]]))
    expect(base.get('paths')?.size).toBe(1)
    expect(updated?.get('paths')?.get(hikingScale[3].color)).toEqual([9])
    expect(updated?.get('paths')?.get(hikingScale[0].color)).toEqual([7])
  })
  it('skips short or already measured trails and rejects clipped, mismatched and corrupt readings', async () => {
    expect(terrainTarget(row, new Map())).toEqual(target)
    for (const tested of [
      { ...row, lengthM: 42 },
      { ...row, trail: { ...row.trail, climb: 0 } },
      { ...row, trail: { ...row.trail, profile: [15, 22] } },
    ])
      expect(terrainTarget(tested, new Map())).toBeUndefined()
    expect(terrainSamples({ ...target, length: 700 }, [line])).toBeUndefined()
    expect(terrainSamples({ ...target, id: 19 }, [line])).toBeUndefined()
    expect(
      terrainSamples({ ...target, length: 111195 }, [
        {
          ...line,
          geometry: {
            type: 'LineString',
            coordinates: [
              [1, 0],
              [1, 1],
            ],
          },
        },
      ]),
    ).toHaveLength(100)
    for (const elevation of [[1, null], [1], [], [1, 99999]])
      expect(() => terrainProfile(target, { elevation }, 2)).toThrow()
    const controller = new AbortController()
    controller.abort()
    const read = vi.fn()
    await expect(lookupTerrain({ ...target, lines: async () => [line] }, read, controller.signal)).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  })
})
