import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import type { FeatureCollection, MultiPolygon, Point } from 'geojson'
import { describe, expect, it } from 'vitest'
import { normalizeProjectPackage } from '@/lib/projectPackages'
import { parseEditorialDocument } from './editorial/model/validate.mjs'

const root = 'public/data/story-documents/bc-rule-of-road'
const read = (name: string) => JSON.parse(readFileSync(`${root}/${name}`, 'utf8'))
const raw = JSON.parse(readFileSync('public/data/projects/bc-rule-of-road.json', 'utf8'))
const document = parseEditorialDocument(read('story.json'))

describe('BC rule-of-road historical story', () => {
  it('registers a valid native story with working local media, maps and downloads', () => {
    const project = normalizeProjectPackage(raw)
    expect(project?.workspace?.type).toBe('story-map')
    expect(document.chapters.length).toBeGreaterThanOrEqual(6)
    const localUrls = new Set<string>()
    const visit = (value: unknown) => {
      if (typeof value === 'string' && value.startsWith('/data/')) localUrls.add(value)
      else if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') Object.values(value).forEach(visit)
    }
    visit(raw)
    visit(document)
    for (const url of localUrls) expect(existsSync(`public${url.split('#')[0]}`), url).toBe(true)
  })

  it('uses the amended 6 a.m. changeover throughout exported geographic data', () => {
    const districts = read('districts.geojson') as FeatureCollection<MultiPolygon>
    const segments = read('boundary-segments.geojson') as FeatureCollection
    for (const feature of [...districts.features, ...segments.features]) {
      expect(feature.properties?.valid_to_exclusive).toBe('1922-01-01T06:00:00')
      expect(feature.properties?.date_amendment_source).toContain('981092018')
      expect(feature.properties?.time_reference).toMatch(/local civil/i)
    }
    expect(districts.features.find((f) => f.properties?.district_id === 1)?.properties?.statutory_right_from).toBe(
      '1922-01-01T06:00:00',
    )
    expect(districts.features.find((f) => f.properties?.district_id === 2)?.properties?.statutory_right_from).toBe(
      '1920-07-15',
    )
  })

  it('places the story cities in their stated district without ambiguous coastal or boundary points', () => {
    const districts = read('districts.geojson') as FeatureCollection<MultiPolygon>
    const places = read('places.geojson') as FeatureCollection<Point>
    for (const ambiguous of ['hope', 'lytton', 'prince-rupert']) {
      expect(places.features.map((f) => f.properties?.id)).not.toContain(ambiguous)
    }
    for (const place of places.features) {
      const containing = districts.features.filter((district) => booleanPointInPolygon(place, district))
      expect(containing, String(place.properties?.name)).toHaveLength(1)
      expect(containing[0].properties?.district_id).toBe(place.properties?.expected_district)
    }
    expect(places.features.find((f) => f.properties?.id === 'prince-george')?.properties?.expected_district).toBe(2)
  })

  it('preserves three distinct time states on one geographic source', () => {
    const layers = document.maps.traffic.layers
    const timeLayers = ['before', 'split', 'uniform'].map((id) =>
      layers.find((layer) => layer.id === document.views[id].visibleLayerIds[0]),
    )
    expect(new Set(timeLayers.map((layer) => layer?.data)).size).toBe(1)
    const colors = timeLayers.map((layer) => layer?.category?.colors)
    expect(colors[0]?.['1']).toBe(colors[0]?.['2'])
    expect(colors[1]?.['1']).not.toBe(colors[1]?.['2'])
    expect(colors[2]?.['1']).toBe(colors[2]?.['2'])
    expect(colors[0]?.['1']).not.toBe(colors[2]?.['1'])
    expect(document.maps.traffic.categoryProperty).toBeUndefined()
    const tour = document.chapters.flatMap((chapter) => chapter.blocks).find((block) => block.id === 'boundary-tour')
    if (tour?.type !== 'tour') throw new Error('Boundary explanation must remain a geographic tour')
    expect(tour.stops).toHaveLength(6)
    const anchors = read('boundary-anchors.geojson') as FeatureCollection<Point>
    tour.stops.forEach((stop, index) => {
      expect(stop.coordinates).toEqual(anchors.features[index].geometry.coordinates)
      expect(stop.media.src).toMatch(new RegExp(`boundary-S0${index + 1}\\.svg$`))
    })
  })

  it('keeps downloadable provenance tied to the files that actually ship', () => {
    const provenance = read('provenance.json')
    for (const [name, record] of Object.entries(provenance.files) as [string, { bytes: number; sha256: string }][]) {
      const bytes = readFileSync(`${root}/${name}`)
      expect(bytes.length, name).toBe(record.bytes)
      expect(createHash('sha256').update(bytes).digest('hex'), name).toBe(record.sha256)
    }
    expect(provenance.geometry.coordinates_modified).toBe(false)
    expect(provenance.geometry.all_segments_provisional).toBe(true)
    for (const poster of provenance.posters) {
      expect(poster.status).toMatch(/reconstruction/i)
      expect(poster.modified).toBe(false)
      expect(readFileSync(`${root}/${poster.file}`, 'utf8')).not.toMatch(/<image\b|data:image/)
    }
  })
})
