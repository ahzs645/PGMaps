import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { sceneLayers, sceneCamera } from '@/lib/mapApps/projectScene'
import { storyLayout } from '@/lib/mapApps/storyNavigation'
import type { View } from '../src/offline/area'
import { selectTool } from '../src/offline/toolSnapshots'
import {
  archiveMap,
  archivePresentation,
  archiveViews,
  downloadedChapter,
  excludedLayers,
  offlineLayerSummary,
  offlineMapSummary,
  storedMap,
  storedPresentation,
} from '../src/projects/archive'
import { chapterViews, projectBook, type Book, type Package } from '../src/projects/book'
import { projectFrame } from '../src/projects/projectFrame'
import { sceneSize } from '../src/projects/sceneSize'
import type { Frame } from '../src/projects/sources'

const view: View = { camera: { lng: -122.75, lat: 53.914, z: 8 }, bounds: [-123, 53, -122, 54] }
const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const source: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Single stored geometry' },
      geometry: { type: 'Point', coordinates: [-122, 54] },
    },
  ],
}
function fixture(file: string) {
  const raw = JSON.parse(
    readFileSync(new URL('../../../public/data/projects/' + file + '.json', import.meta.url), 'utf8'),
  ) as Package
  return projectBook(raw)!
}
function live(book: Book, index: number) {
  const chapter = book.scenes[index]
  const layers = sceneLayers(book, chapter, chapter.visibleLayerIds).map((style) => ({ style, source }))
  return { chapter: index, ...projectFrame(book, chapter, layers) }
}
function roundTrip(book: Book, chapter?: number) {
  const map =
    chapter == null
      ? undefined
      : archiveViews(archiveMap(chapter, book.scenes[chapter].title, live(book, chapter))!, book)
  const selection = selectTool(view, 'projects', {
    kind: 'projects',
    map,
    presentation: archivePresentation(book),
    story: { project: 'story', title: 'Example', layer: 'Stories', detail: [], facts: { story: 'example.json' } },
    chapters: book.scenes.map(({ title, text, label }) => ({ title, text, label, callout: '' })),
  })
  return JSON.parse(JSON.stringify(selection.places[0]))
}
it('retains the authored layout with or without maps, including mixed sidecars and text-only covers', () => {
  const book = fixture('example/sidecar-mixed')
  book.scenes.forEach((scene, i) => {
    scene.id = 'sample-' + i
  })
  book.cover = { title: 'Cover', byline: 'Author', summary: 'Introduction', poster: 'https://example.test/remote.jpg' }
  for (const chapter of [undefined, 1]) {
    const record = roundTrip(book, chapter)
    const layout = storedPresentation(record)!
    expect(layout.options).toEqual(book.workspace.options)
    expect(layout.sectionIds).toEqual(book.scenes.map((s) => s.id))
    expect(layout.presentations).toEqual(book.scenes.map((s) => s.presentation))
    expect(layout.cover).toEqual({ title: 'Cover', summary: 'Introduction', byline: 'Author' })
    expect(JSON.stringify(record)).not.toContain('remote.jpg')
    expect(storyLayout(layout.options, layout.presentations.some(Boolean), layout.document).layout).toBe('sidecar')
    expect(!!storedMap(record)).toBe(chapter != null)
    record.savedPresentation.presentations.pop()
    expect(storedPresentation(record)).toBeUndefined()
  }
  const linked = roundTrip({ ...book, steps: [[]] }, 0)
  expect(storedPresentation(linked)?.document).toBe(true)
  expect(storedMap(linked)?.views).toBeUndefined()
  expect(storedPresentation()).toBeUndefined()
})
it('reuses one downloaded source for eligible chapters with web paint, pins, legends and camera', () => {
  const book = fixture('example/slides')
  const record = roundTrip(book, 0)
  const saved = storedMap(record)!
  expect(offlineMapSummary(saved)).toContain('2 chapters')
  expect(JSON.stringify(record).match(/Single stored geometry/g)).toHaveLength(1)
  expect(downloadedChapter(saved, 0, 390, 240)?.camera).toEqual(view.camera)
  for (const [width, height] of [
    [390, 240],
    [890, 744],
  ]) {
    const next = downloadedChapter(saved, 1, width, height)!
    expect(next.frame).toEqual(live(book, 1))
    expect(next.frame.layers[0].source).toBe(saved.frame.layers[0].source)
    expect(next.camera).toEqual(sceneCamera(book, book.scenes[1], chapterViews(book, 1)[0], width, height))
    expect(downloadedChapter(saved, 2, width, height)).toBeUndefined()
  }
  saved.views![0].visibleLayerIds = ['missing']
  expect(downloadedChapter(saved, 1, 390, 240)).toBeUndefined()
  expect(downloadedChapter(saved, 0, 390, 240)?.frame).toBe(saved.frame)
})
it('does not substitute partial data for comparison views or viewport requests', () => {
  const book = fixture('example/sidecar-mixed')
  const layer = live(book, 0).layers[0]
  const all = book.workspace.layers.map((layer) => layer.id)
  const layers = sceneLayers(book, book.scenes[0], all).map((style) => ({ style, source }))
  const saved = archiveViews(archiveMap(0, 'First', { layers, pins })!, book)
  expect(saved.views?.map((v) => v.chapter)).toEqual([1, 2, 4, 5])
  const arc = {
    ...layer.style,
    label: 'Buildings',
    layer: { ...layer.style.layer, webMap: [{ id: 'web', visible: true }] },
  }
  const partial = archiveMap(0, 'Viewport', { pins, layers: [{ style: arc, source, missingRaster: true }] })!
  expect(offlineLayerSummary(partial)).toContain('Buildings (loaded area only)')
  expect(offlineLayerSummary(partial)).toContain('Buildings (missing imagery)')
  expect(archiveViews(partial, book).views).toBeUndefined()
})
it('names exclusions before saving and keeps restricted, streaming and failed data off disk', () => {
  const { style } = live(fixture('example/slides'), 0).layers[0]
  const frame: Frame = {
    pins,
    layers: [
      { style: { ...style, label: 'Remote' }, raster: { tiles: ['https://example.test/tiles'], opacity: 1 } },
      {
        style: { ...style, label: 'Boundaries', layer: { ...style.layer, data: 'https://maps.gov.bc.ca/restricted' } },
        source,
      },
      { style: { ...style, label: 'Archive', layer: { ...style.layer, format: 'pmtiles' } } },
      { style: { ...style, label: 'Stations' }, source: pins, warning: 'Load failed' },
    ],
  }
  expect(excludedLayers(frame)).toEqual([
    'Remote (streaming imagery)',
    'Boundaries (live boundary)',
    'Archive (streaming tiles)',
    'Stations (unavailable)',
  ])
  expect(archiveMap(0, 'Online', frame)).toBeUndefined()
  const copy = archiveMap(0, 'Mixed', { ...frame, layers: [...frame.layers, { style, source }] })!
  expect(copy.omitted).toBe(4)
  expect(copy.excluded).toEqual(excludedLayers(frame))
  expect(JSON.stringify(copy)).not.toMatch(/example.test|restricted|Load failed/)
})
it('fits the same visible pane on download and online without subtracting the header twice', () => {
  const window = { width: 390, height: 844 }
  const frame = { ...window, left: 0, bottom: 380 }
  expect(sceneSize(window, { frame, stage: { top: 142 } })).toEqual({ width: 390, height: 238 })
  expect(sceneSize(window, { frame: { ...frame, left: 100 } })).toEqual({ width: 290, height: 280 })
})
