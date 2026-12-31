import { createExpression } from '@maplibre/maplibre-gl-style-spec'
import { describe, expect, it } from 'vitest'
import { miniAppFeature, miniAppLegend, miniAppPaint, parseMiniAppManifest } from './miniApp'
import { indexReader, miniMapDifficulty, parseMiniMapIndex, searchMiniMap } from './miniMapIndex'
import {
  ratingChoices,
  darkTrailEdge,
  miniMapLineLabel,
  miniMapRowColour,
  trailLegend,
  trailWidth,
} from './miniMapStyle'
import { parseTrailDetails, trailHit, trailSummary } from './trailDetails'
import { hikingLimits, hikingScale, rateTrail } from './trailRatings'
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
  it('matches visible line colours for legacy IDs, missing elevation, fallback ratings and hidden layers', () => {
    const easy = { label: 'Easy', color: '#46B414' }
    const unknown = { label: 'Unknown', color: '#FF0000' }
    const parsed = parseMiniAppManifest({
      ...manifest,
      layers: [
        {
          id: 'legacy',
          geometry: 'line',
          label: 'Older',
          color: '#123456',
          count: 3,
          visible: true,
          palette: [easy, unknown],
        },
        { ...paths, palette: [easy] },
      ],
    })
    const groups = new Map([['legacy', new Map([[hikingScale[3].color, [1]]])]])
    const key = trailLegend(parsed, groups, 'effort', ['paths'])
    expect(key.layerIds).toEqual(['legacy'])
    expect(
      key.inView([
        { id: '1', properties: { layer_id: 'legacy', difficulty: 'Easy' } },
        { id: 2, properties: { layer_id: 'legacy', difficulty: 'Easy' } },
        { id: 3, properties: { layer_id: 'legacy', difficulty: 'Unlisted' } },
        { id: 4, sourceLayer: 'paths', properties: { hike_m2: 100 } },
      ]),
    ).toEqual([
      { title: 'Hiking effort', items: [hikingScale[3]] },
      { title: 'Source ratings', items: [easy, unknown] },
    ])
    expect(key.inView([])).toEqual([])
  })

  it('restores the old BC source colours and keeps estimates selectable across all presentations', async () => {
    const legacy = {
      ...manifest,
      id: 'bc-offline-trailforks',
      layers: [{ ...paths, id: 'offline', palette: [{ label: 'Chair lift', color: '#666666' }] }],
    }
    const parsed = parseMiniAppManifest(legacy)
    const layer = parsed.layers[0]
    expect(ratingChoices(parsed)).toEqual(['source', 'effort', 'time', 'clubs', 'steep'])
    const ratings = trailLegend(parsed, undefined, 'source')
    expect(ratings.single).toBe('offline')
    expect(ratings.inView([])).toEqual([])
    const lines = [
      { properties: { layer_id: 'offline', difficulty: 'Intermediate', hike_m2: hikingLimits[0] } },
      { sourceLayer: 'offline', properties: { difficulty: 'Easy', hike_m2: 0 } },
    ]
    expect(ratings.inView([...lines, lines[0]])).toEqual([
      {
        title: 'Source ratings',
        items: [
          { label: 'Easy', color: '#46B414' },
          { label: 'Intermediate', color: '#148CF0' },
        ],
      },
    ])
    expect(trailLegend(parsed, undefined, 'effort').inView(lines)).toEqual([
      { title: 'Hiking effort', items: hikingScale.slice(0, 2) },
    ])
    expect(trailLegend(parsed, undefined, 'effort', ['offline']).inView(lines)).toEqual([])
    expect(
      trailLegend({ ...parsed, layers: [layer, { ...layer, id: 'routes' }] }, undefined, 'source').single,
    ).toBeUndefined()
    expect(miniAppLegend(parsed, [], 'source')[0].swatches).toHaveLength(14)
    expect(miniAppLegend(parsed, [], 'effort')[0].swatches).toEqual(hikingScale)
    expect(parseMiniAppManifest({ ...legacy, id: 'unrelated' }).layers[0].palette).toEqual(legacy.layers[0].palette)
    const [row] = await parseMiniMapIndex(line.replace('"paths"', '"offline"'), parsed)
    const colour = miniMapRowColour(layer, row, 'source')
    expect(colour).toBe('#46B414')
    expect(miniMapRowColour(layer, row, 'effort')).toBe(hikingScale[2].color)
    expect(miniMapDifficulty(row, 'source')).toBe('Easy')
    expect(searchMiniMap([row], 'Example Easy', 'source')).toEqual([row])
    expect(searchMiniMap([row], 'Example strenuous', 'source')).toEqual([])
    expect(searchMiniMap([row], 'Example strenuous', 'effort')).toEqual([row])
    const summary = trailSummary({ ...row, rating: 'source', ratingColor: colour, trail: row.trail! }, true)
    expect(summary.profileColor).toBe(colour)
    expect(summary.facts[0]).toEqual(['Source rating', 'Easy', colour])
    const ink = miniMapLineLabel(layer, undefined, 'source').paint['text-color']
    expect(miniAppPaint(layer, undefined, 'source')).toMatchObject({ 'line-color': ink })
    const expr = createExpression(ink, 'layers[0].paint.line-color')
    if (expr.result === 'error') throw Error(JSON.stringify(expr.value))
    for (const [difficulty, expected] of [
      ['Intermediate', '#148CF0'],
      ['Very difficult', '#000000'],
      ['Easy', '#46B414'],
      ['Extremely difficult', '#BE0014'],
    ]) {
      expect(
        expr.value.evaluateWithoutErrorHandling(
          { zoom: 12 },
          { type: 'LineString', properties: { difficulty, hike_m2: 1 } },
        ),
      ).toBe(expected)
    }
    expect(darkTrailEdge(layer)?.filter).toEqual([
      'in',
      ['get', 'difficulty'],
      ['literal', ['Very difficult', 'Severe']],
    ])
    const custom = [{ label: 'Easy', color: '#778899' }]
    expect(
      parseMiniAppManifest({ ...legacy, layers: [{ ...legacy.layers[0], palette: custom }] }).layers[0].palette,
    ).toEqual(custom)
  })

  it('thins trails at overview zooms without hiding them or changing unrelated line layers', () => {
    const layer = parseMiniAppManifest(manifest).layers[0]
    const paint = miniAppPaint(layer)
    expect(paint).toHaveProperty('line-width', trailWidth)
    const expr = createExpression(trailWidth, 'layers[0].paint.line-width')
    if (expr.result === 'error') throw Error(JSON.stringify(expr.value))
    expect([5, 9, 12, 15, 18].map((zoom) => expr.value.evaluateWithoutErrorHandling({ zoom }))).toEqual([
      0.65, 0.9, 1.35, 1.9, 2.3,
    ])
    // Names show from the overview, longest trail first; an older package without lengths keeps its order.
    const label = miniMapLineLabel(layer)
    expect(label.minzoom).toBeLessThanOrEqual(10)
    // Level on the map from far out; along the trail once it is straight enough for its name.
    expect(label.layout['text-rotation-alignment']).toEqual(['step', ['zoom'], 'viewport', 14, 'map'])
    const sort = createExpression(label.layout['symbol-sort-key'], 'layers[0].layout.symbol-sort-key')
    if (sort.result === 'error') throw Error(JSON.stringify(sort.value))
    const key = (properties: Record<string, unknown>) =>
      sort.value.evaluateWithoutErrorHandling({ zoom: 10 }, { type: 2, properties } as never)
    expect(key({ length_m: 9000 })).toBeLessThan(key({ length_m: 400 }))
    expect(key({})).toBeCloseTo(0)
    expect(miniMapLineLabel({ ...layer, hiking: undefined, palette: undefined })).toMatchObject({ minzoom: 12 })
    expect(miniAppPaint({ ...layer, hiking: undefined })).toHaveProperty('line-width', 2.5)
  })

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
      expect(painted({ hike_m2: product })).toBe(rateTrail('effort', { metres: 1, climb: product })?.color)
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
