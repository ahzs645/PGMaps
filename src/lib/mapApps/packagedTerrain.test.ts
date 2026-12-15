import { createExpression } from '@maplibre/maplibre-gl-style-spec'
import { describe, expect, it } from 'vitest'
import { miniAppFeature, miniAppLegend, miniAppPaint, parseMiniAppManifest } from './miniApp'
import { indexReader, miniMapDifficulty, parseMiniMapIndex, searchMiniMap } from './miniMapIndex'
import { miniMapLineLabel } from './miniMapStyle'
import { hikingLimits, hikingRating, hikingScale, parseTrailDetails, trailHit, trailSummary } from './trailDetails'
import { terrainInfoFor, terrainTarget } from './trailTerrain'

const paths = { id: 'paths', geometry: 'line', label: 'Paths', color: '#00aaff', count: 1, visible: true, hiking: true }
const manifest = {
  format: 'pgmaps-minimap-v2',
  title: 'Offline trails',
  id: 'test',
  attribution: 'Example',
  description: 'Example',
  bounds: [-123, 53, -122, 54],
  layers: [paths],
}
const data = { at: [-122.83, 53.89], terrain: 'cop30', climb: 270, descent: 449, grade: -1.4, profile: [800, 890, 700] }
const line =
  JSON.stringify([
    1,
    'paths',
    'Example',
    ...manifest.bounds,
    'Provider',
    'Overview',
    'Easy',
    'Hiking',
    12510,
    '',
    data,
  ]) + '\n'

describe('Packaged terrain', () => {
  it('colours the first vector tile and its label without indexing thousands of IDs', async () => {
    const app = parseMiniAppManifest(manifest)
    const reader = indexReader(app)
    await reader.read(line)
    expect(reader.finish().size).toBe(0)
    expect(miniAppLegend(app, [])[0].swatches).toEqual(hikingScale)
    const paint = miniAppPaint(app.layers[0])
    if (!('line-color' in paint)) throw Error('Expected a line layer')
    const color = paint['line-color']
    expect(miniMapLineLabel(app.layers[0]).paint['text-color']).toEqual(color)
    const parsed = createExpression(color, 'layers[0].paint.line-color')
    if (parsed.result === 'error') throw Error(JSON.stringify(parsed.value))
    function painted(properties: Record<string, unknown>) {
      return (
        parsed.result === 'success' &&
        parsed.value.evaluateWithoutErrorHandling({ zoom: 9 }, { type: 'LineString', properties })
      )
    }
    for (const product of [0, ...hikingLimits.flatMap((m) => [m - 1, m, m + 1]), 12510 * 270]) {
      expect(painted({ hike_m2: product })).toBe(hikingRating(1, product)?.color)
    }
    expect(painted({})).toBe(paths.color)
    expect(painted({ hike_m2: 'unknown' })).toBe(paths.color)
    expect(painted({ hike_m2: -1 })).toBe(paths.color)
  })

  it('agrees on tap, search, table and reversal with no elevation request', async () => {
    const rows = await parseMiniMapIndex(line, parseMiniAppManifest(manifest))
    const [hit] = searchMiniMap(rows, 'moderately strenuous terrain')
    expect(miniMapDifficulty(hit)).toBe('Moderately strenuous (est. hike)')
    expect(terrainTarget(hit, new Map())).toBeUndefined()
    const tapped = miniAppFeature({ name: 'Example', trail: JSON.stringify(data), length_m: 12510 }, 'Test')
    expect(tapped.trail).toEqual(hit.trail)
    const trail = tapped.trail!
    expect(terrainInfoFor(trail).description).toContain('30 m')
    expect(trailSummary({ ...tapped, trail }).profileColor).toBe(hikingScale[2].color)
    expect(trailSummary({ ...tapped, trail }, true).profileColor).toBe(hikingScale[3].color)
    const measured = { properties: { name: 'Example', trail: JSON.stringify({ at: data.at, profile: [1, 2] }) } }
    expect(trailHit([{ properties: { name: 'Example', trail: JSON.stringify(data) } }, measured])).toBe(measured)
  })

  it('keeps source stats, disconnected parts and non-hiking routes distinct', async () => {
    const [row] = await parseMiniMapIndex(line, parseMiniAppManifest(manifest))
    const original = parseTrailDetails({ ...data, terrain: 'cop30-profile' })
    expect(trailSummary({ ...row, trail: original }).stats[1]).toEqual(['Climb', '270 m'])
    const parts = parseTrailDetails({ at: data.at, terrain: 'cop30-parts', climb: 0, descent: 10 })
    expect(trailSummary({ ...row, trail: parts }).canReverse).toBe(false)
    expect(terrainTarget({ ...row, trail: parts }, new Map())).toBeUndefined()
    const road = parseTrailDetails({ ...data, route: 'Access road' })
    expect(miniMapDifficulty({ ...row, trail: road })).toBe('Access road')
    expect(trailSummary({ ...row, trail: road }).profileColor).toBeUndefined()
  })

  it('rejects unsupported terrain metadata and legend flags', () => {
    for (const patch of [
      { terrain: 'https://example.org' },
      { terrain: 'cop30-parts' },
      { climb: null },
      { relative: true },
      { route: 'Path' },
      { estimated: true },
    ]) {
      expect(() => parseTrailDetails({ ...data, ...patch })).toThrow()
    }
    for (const patch of [{ geometry: 'point' }, { hiking: 'yes' }]) {
      expect(() => parseMiniAppManifest({ ...manifest, layers: [{ ...paths, ...patch }] })).toThrow()
    }
  })
})
