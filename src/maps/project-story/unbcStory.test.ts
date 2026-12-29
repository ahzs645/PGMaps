import { existsSync, readFileSync } from 'node:fs'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson'
import { describe, expect, it } from 'vitest'
import { normalizeProjectPackage } from '@/lib/projectPackages'
import { parseEditorialDocument } from './editorial/model/validate.mjs'

const read = (url: string) => JSON.parse(readFileSync('public' + url, 'utf8'))
const project = read('/data/projects/unbc-from-the-inside.json')
const story = parseEditorialDocument(read(project.workspace.document.data))
const tours = story.chapters.flatMap((chapter) => chapter.blocks.filter((block) => block.type === 'tour'))

describe('UNBC from the inside', () => {
  it('loads in the story reader with all local maps, images and the film guide', () => {
    expect(normalizeProjectPackage(project)?.workspace?.type).toBe('story-map')
    const files = new Set(JSON.stringify([project, story]).match(/\/data\/story-documents\/unbc\/[^"]+/g))
    expect(files.has('/data/story-documents/unbc/guide.pdf')).toBe(true)
    for (const url of files) expect(existsSync('public' + url), url).toBe(true)
  })

  it('keeps the highlighted rooms and cameras on the floor visited by each tour', () => {
    const rooms: FeatureCollection<Polygon | MultiPolygon> = read('/data/story-documents/unbc/references.geojson')
    const highlights = new Set()
    expect(tours.map((tour) => tour.stops.length)).toEqual([5, 3, 3])
    for (const tour of tours) {
      const floor = tour.id === 'upper-tour' ? 2 : 1
      for (const stop of tour.stops) {
        const view = story.views[stop.viewId]
        expect(view.camera?.center).toEqual(stop.coordinates)
        const id = view.highlights?.[0]?.values[0]
        expect(view.visibleLayerIds).toEqual(id ? [`floor-${floor}`, 'reference'] : [`floor-${floor}`])
        if (!id) continue
        const room = rooms.features.find((feature) => feature.properties?.id === id)
        expect(room?.properties?.level).toBe(floor)
        expect(room && booleanPointInPolygon({ type: 'Point', coordinates: stop.coordinates }, room), stop.id).toBe(
          true,
        )
        highlights.add(id)
      }
    }
    expect(highlights.size).toBe(rooms.features.length)
  })
})
