import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'
import { sceneCamera, sceneLayers } from '@/lib/mapApps/projectScene'
import { observationArchive } from '@/lib/mapApps/observationTiles'
import { recordsSize, sizePreview } from '../src/offline/estimate'
import { MAX_BYTES, type View } from '../src/offline/area'
import { transfer } from '../src/offline/transfer'
import { selectTool } from '../src/offline/toolSnapshots'
import { reader } from '../src/maps/source'
import {
  archiveMap,
  archiveComparison,
  archiveViews,
  comparisonFrames,
  downloadedView,
  offlineLayerSummary,
  offlineMapSummary,
  observationFiles,
  storedMap,
  validMap,
  type ComparisonFrames,
} from '../src/projects/archive'
import { comparisonViews, projectBook, type Package } from '../src/projects/book'
import { SceneSources, type Frame } from '../src/projects/sources'
import { projectFrame } from '../src/projects/projectFrame'

const selection: View = { camera: { lng: -122.18, lat: 54, z: 8 }, bounds: [-123, 53, -122, 55] }
const bounds: View['bounds'] = [-129, 51, -119, 58]
function read<T>(path: string): T {
  const file = readFileSync(new URL('../../../public' + path, import.meta.url))
  return JSON.parse((path.endsWith('.gz') ? gunzipSync(file) : file).toString())
}
function book(file: string) {
  return projectBook(read<Package>('/data/projects/' + file + '.json'))!
}
const story = { project: 'sample', title: 'Comparison', layer: 'Stories', detail: [], facts: { story: 'example.json' } }
const chapters = book('example/sidecar-mixed').scenes.map(({ title, label, text }) => ({
  title,
  label,
  text,
  callout: '',
}))
const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
function smallPair(): ComparisonFrames {
  const example = book('example/slides')
  const source: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [-123, 54] }, properties: { name: 'Only one copy' } },
    ],
  }
  function frame(index: number): Frame {
    const scene = example.scenes[index]
    return projectFrame(
      example,
      scene,
      sceneLayers(example, scene, scene.visibleLayerIds).map((style) => ({ style, source })),
    )
  }
  return { labels: ['Before', 'After'], target: selection.camera, frames: [frame(0), frame(1)] }
}
it.each(['docked', 'floating', 'mixed', 'slideshow'])(
  'replays both published %s maps with local data and zero network reads',
  async (variant) => {
    const example = book('example/sidecar-' + variant)
    const index = example.scenes.findIndex((s) => s.comparison)
    const [views] = comparisonViews(example, index, null)
    const signal = new AbortController().signal
    const r = { ...reader(signal), json: async <T>(path: string) => read<T>(path) }
    const sources = new SceneSources(example)
    const load = async (v: (typeof views)[number]) =>
      projectFrame(example, v.scene, await sources.load(r, sceneLayers(example, v.scene, v.ids)))
    const left = await load(views[0])
    const right = await load(views[1])
    const target = sceneCamera(example, views[0].scene, views[0], 390, 280)!
    const copy = archiveComparison(index, example.scenes[index].title, 0, {
      frames: [left, right],
      labels: [views[0].label, views[1].label],
      target,
    })
    expect(copy.excluded).toEqual([])
    const map = archiveViews(copy.map!, example)
    const data = selectTool(selection, 'projects', { kind: 'projects', map, story, chapters, comparisonBounds: bounds })
    expect(data.camera).toEqual(target)
    expect(data.bounds).toEqual(bounds)
    const get = vi.fn(async () => {
      throw Error('Unexpected request')
    })
    let raw = ''
    const stats = await transfer(
      { selection: data, name: 'Split', includeData: true },
      {
        get,
        write: async (_, bytes) => {
          raw = new TextDecoder().decode(bytes)
        },
        append: async () => {},
        finish: async () => {},
      },
      signal,
      () => {},
    )
    expect(get).not.toHaveBeenCalled()
    expect(stats.bytes).toBe(recordsSize(data.places))
    expect(stats.bytes).toBeLessThan(MAX_BYTES)
    const saved = storedMap(JSON.parse(raw)[0])!
    expect(offlineMapSummary(saved)).toMatch(/Both sides/)
    const pair = downloadedView(saved, index, 0, 'split', 390, 280)?.pair!
    expect(pair.target).toEqual(target)
    for (const i of [0, 1] as const) {
      const frame = downloadedView(saved, index, 0, i ? 'right' : 'left', 390, 280)?.frame
      expect(offlineLayerSummary(saved)).toContain(views[i].label)
      expect(frame?.layers[0].style.layer.id).toEqual(views[i].ids[0])
      expect(frame?.layers[0].source?.features.length).toBeGreaterThan(0)
      expect(frame?.layers[0].legend).toEqual((i ? right : left).layers[0].legend)
      expect(frame?.pins).toEqual((i ? right : left).pins)
    }
    expect(downloadedView(saved, 0, 0, 'split', 390, 280)?.pair).toBeUndefined()
    expect(downloadedView(saved, index, 0, 'split', 390, 280)?.pair?.labels).toEqual(pair.labels)
  },
)
it('keeps step addresses and source references while saving two different paints', () => {
  const original = smallPair()
  const copy = archiveComparison(0, 'Maps', 3, original, 6).map!
  const saved = JSON.parse(JSON.stringify(copy))
  expect(JSON.stringify(saved).match(/Only one copy/g)).toHaveLength(1)
  const pair = comparisonFrames(saved)!
  expect(pair.frames[0].layers[0].source).toBe(pair.frames[1].layers[0].source)
  expect(pair.frames[1].layers[0].style).toEqual(original.frames[1].layers[0].style)
  expect(saved.comparison.step).toBe(6)
  expect(downloadedView(saved, 0, 2, 'split', 390, 280)).toBeUndefined()
  expect(downloadedView(saved, 0, 3, 'right', 390, 280)?.title).toBe('After')
  saved.comparison.right.layers[0].fromLeft = 99
  expect(validMap(saved)).toBe(false)
})
it('refuses remote, incomplete or damaged sides and keeps previous single-map downloads usable', () => {
  for (const side of [0, 1]) {
    const pair = smallPair()
    pair.frames[side].layers[0].raster = { tiles: ['https://example.invalid/tiles'], opacity: 1 }
    const result = archiveComparison(0, 'Maps', 0, pair)
    expect(result.map).toBeUndefined()
    expect(result.excluded[0]).toContain(pair.labels[side])
  }
  const original = smallPair()
  const left = archiveMap(0, 'Before', original.frames[0])!
  expect(downloadedView(left, 0, 0, 'split', 390, 280)?.frame).toBe(left.frame)
  expect(comparisonFrames(left)).toBeUndefined()
  const damaged = archiveComparison(0, 'Maps', 0, original).map!
  damaged.comparison!.right.layers[0].raster = { tiles: ['https://example.invalid'], opacity: 1 }
  expect(validMap(damaged)).toBe(false)
  expect(() => selectTool(selection, 'projects', { kind: 'projects', story, chapters, map: damaged })).toThrow()
})
it('counts companion archives on both sides, sharing only matching files and rebinding local paths', () => {
  function observations(file: string): Frame {
    const example = book(file)
    const scene = example.scenes[0]
    const [style] = sceneLayers(example, scene, scene.visibleLayerIds)
    const { bytes, count } = observationArchive(style.layer)!
    return {
      pins,
      layers: [
        { style, tiles: { pmtilesUrl: 'https://example.invalid/online', bytes, count, sourceLayer: 'observations' } },
      ],
    }
  }
  const left = observations('inaturalist-species-at-risk-live-bc')
  const full = archiveComparison(0, 'Large pair', 0, {
    labels: ['Left', 'Right'],
    target: selection.camera,
    frames: [
      { ...left, layers: Array.from({ length: 4 }, () => left.layers[0]) },
      { ...left, layers: Array.from({ length: 2 }, () => observations('inaturalist-species-at-risk-bc').layers[0]) },
    ],
  }).map!
  const large = selectTool(selection, 'projects', { kind: 'projects', story, chapters, map: full })
  expect(sizePreview(large.places, 'data').records).toBeGreaterThan(MAX_BYTES)
  for (const right of [left, observations('inaturalist-species-at-risk-bc')]) {
    const copy = archiveComparison(0, 'Observations', 0, {
      labels: ['Before', 'After'],
      target: selection.camera,
      frames: [left, right],
    }).map!
    const { places } = selectTool(selection, 'projects', { kind: 'projects', story, chapters, map: copy })
    expect(JSON.stringify(places)).not.toContain('example.invalid')
    const files = observationFiles(places[0])
    expect(files.length).toBe(right === left ? 1 : 2)
    expect(recordsSize(places)).toBe(
      new TextEncoder().encode(JSON.stringify(places)).length + files.reduce((sum, f) => sum + f.tiles.bytes, 0),
    )
    for (const f of files) f.tiles.pmtilesUrl = 'file:///' + f.name
    const pair = comparisonFrames(storedMap(places[0])!)!
    for (const f of pair.frames) expect(f.layers[0].tiles?.pmtilesUrl).toMatch(/^file:/)
    files[0].tiles.pmtilesUrl = 'https://example.invalid/forged'
    expect(storedMap(places[0])).toBeUndefined()
  }
})
