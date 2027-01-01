import { describe, expect, it, vi } from 'vitest'
import { layersFromGeoJson } from '@/lib/gis/layers'
import { MAX_POINT_PAIRS, pairsInSolve } from '@/lib/photoMatching/pointPairs'
import { frameTimes, matchLabel, matchTypes, references } from '../core/observations'
import { clockText, replayAt } from '../core/route'
import { FILM_DURATION, stops } from '../core/trip'
import { framePath, importLinks, inGrid, linkFile, linksAt, mergeLinks, userPairs, type FrameLink } from './links'
import { east, north, south, west } from './terrainElevation'

const mark: FrameLink = {
  id: 'mark-1',
  title: 'Ridge',
  note: 'Check the western edge',
  time: 88.123,
  x: 12.5,
  y: 75,
  point: [west + 1, south + 2],
  use: 'area',
}

describe('Frame map references', () => {
  const text = linkFile([])
  const file: GeoJSON.FeatureCollection<GeoJSON.Point> = JSON.parse(text)
  const byId = new Map(file.features.map((f) => [f.id, f]))

  it('covers every stop with dated, bounded subject pins in one GIS layer', () => {
    expect(frameTimes).toHaveLength(155)
    expect(frameTimes).toEqual([...new Set(frameTimes)].sort((a, b) => a - b))
    expect(new Set(references.map((r) => r.id))).toEqual(new Set(stops.map((s) => s.id)))
    expect(file.features).toHaveLength(171)
    expect(byId.size).toBe(references.length)
    const { layers, warnings } = layersFromGeoJson(file, { name: 'review' })
    expect(warnings).toEqual([])
    expect(layers).toHaveLength(1)
    expect(layers[0].geometry).toBe('point')
    for (const r of references) {
      const { time, key, x, y } = r
      expect(Number.isInteger(time) && time >= 0 && time <= FILM_DURATION).toBe(true)
      expect(x >= 0 && x <= 100 && y >= 0 && y <= 100 && inGrid(r.point)).toBe(true)
      expect(matchTypes[r.kind]).toBeTruthy()
      expect(r.map.label && r.map.url).toMatch(/^https:\/\//)
      expect(r.note.trim()).toBeTruthy()
      const rider = replayAt(time)
      expect(byId.get(key)).toMatchObject({
        geometry: { type: 'Point', coordinates: r.point },
        properties: {
          key,
          title: r.title,
          note: r.note,
          builtIn: true,
          clock: clockText(time),
          time,
          x,
          y,
          use: 'area',
          anchor: r.id,
          place: r.place,
          confidence: r.kind,
          source: r.map.url,
          sourceName: r.map.label,
          image: 'frames/' + time + '.jpg',
          pgmaps: '/dev/michael-simulator?view=photos&t=' + time + '&feature=' + key,
          replayStop: rider.stop.id,
          replayLon: rider.lng,
          replayLat: rider.lat,
        },
      })
    }
    expect(importLinks(text)).toEqual([])
  })

  it('gives different details in one picture distinct links and keeps distant subjects separate from the rider', () => {
    const shots = file.features.filter((f) => f.properties?.time === 2082)
    expect(shots).toHaveLength(2)
    const [near, far] = shots
    const pin = far.properties!
    expect(pin.image).toEqual(near.properties?.image)
    expect(pin.pgmaps).not.toBe(near.properties?.pgmaps)
    expect(pin.place).toBe('Potosi Mountain')
    expect(pin.replayStop).toBe('winch')
    expect(far.geometry.coordinates).not.toEqual([pin.replayLon, pin.replayLat])
    expect(matchLabel(1038, 'playa')?.key).toBe('ref-1038-playa')
    expect(matchLabel(1038, 'ore')?.key).toBe('ref-1038-ore')
  })
})

describe('Personal frame links', () => {
  const fit: FrameLink = { ...mark, id: 'fit', use: 'control' }
  const check: FrameLink = { ...mark, id: 'check', x: 100, y: 0, use: 'check' }
  const other: FrameLink = { ...fit, id: 'adjacent', time: 88.124 }
  const marks = [mark, fit, check, other]
  it('never reuses a projected area as an input to the camera that located it', () => {
    const projected: FrameLink = { ...mark, projected: true }
    expect(importLinks(linkFile([projected]))).toEqual([projected])
    const circular: FrameLink = { ...projected, use: 'control' }
    expect(userPairs([circular], circular.time, 800, 450, () => 0).pairs).toHaveLength(0)
    expect(() => importLinks(linkFile([circular]))).toThrow(/invalid/)
  })
  it('keeps subsecond marks in GeoJSON and merges repeatedly without replacing local edits', () => {
    const text = linkFile(marks)
    const copy = importLinks(text)
    expect(copy).toEqual(marks)
    const file: GeoJSON.FeatureCollection = JSON.parse(text)
    const props = file.features.find((f) => f.id === mark.id)?.properties
    expect(props).toMatchObject({
      builtIn: false,
      pgmaps: framePath(mark.time),
      confidence: null,
      source: null,
      image: null,
    })
    expect(props?.pgmaps).not.toContain(mark.id)
    const revised = { ...mark, note: 'Updated after export' }
    const kept = mergeLinks([revised], copy)
    expect(kept).toEqual([revised, fit, check, other])
    expect(mergeLinks(kept, copy)).toEqual(kept)
    expect(copy[0]).toEqual(mark)
  })
  it('uses only deliberate same-frame controls, scaling their pixels and reserving independent checks', () => {
    const at = vi.fn(() => 1540)
    expect(linksAt(marks, mark.time)).toEqual([mark, fit, check])
    const pairs = userPairs(marks, mark.time, 1280, 720, at)
    expect(at).toHaveBeenCalledTimes(2)
    expect(at).toHaveBeenCalledWith(...fit.point)
    expect(pairs.off).toEqual([check.id])
    expect(pairs.pairs[1].pixel).toEqual([1280, 0])
    expect(pairsInSolve(pairs)).toEqual([
      { id: 'fit', lng: fit.point[0], lat: fit.point[1], elevation: 1540, pixel: [160, 540] },
    ])
    expect(userPairs(marks, mark.time, 640, 360, at).pairs[0].pixel).toEqual([80, 270])
    expect(userPairs(marks, mark.time, 640, 360, () => NaN)).toEqual({ pairs: [], off: [] })
  })

  const fixture = JSON.parse(linkFile([mark]))
  const one = fixture.features.at(-1)
  const read = (...features: unknown[]) => importLinks(JSON.stringify({ ...fixture, features }))

  it('rejects wrong versions, duplicates, malformed geometries, unbounded values and reserved identifiers', () => {
    expect(() => importLinks(JSON.stringify({ ...fixture, pgmaps: 'unknown' }))).toThrow(/GeoJSON/)
    expect(() => read(one, one)).toThrow(/invalid/)
    for (const id of ['', 'ref-1038-playa', 'bad/id', 'a'.repeat(61)])
      expect(() => read({ ...one, id })).toThrow(/invalid/)
    for (const coordinates of [
      [west - 1, south],
      [west, south - 1],
      [east + 1, north],
      [east, north + 1],
      [west, null],
      [west, south, 0],
    ]) {
      expect(() => read({ ...one, geometry: { type: 'Point', coordinates } })).toThrow(/invalid/)
    }
    expect(() => read({ ...one, geometry: { type: 'LineString', coordinates: [mark.point] } })).toThrow(/invalid/)
    for (const bad of [
      { time: -1 },
      { time: FILM_DURATION + 0.001 },
      { time: 1.1234 },
      { x: -1 },
      { y: 101 },
      { x: null },
      { use: 'auto' },
      { title: ' ' },
      { title: 't'.repeat(101) },
      { note: 'n'.repeat(501) },
    ]) {
      expect(() => read(one, { ...one, id: 'another', properties: { ...one.properties, ...bad } })).toThrow(/invalid/)
    }
    const edges: FrameLink[] = [
      { ...mark, time: 0, point: [west, north] },
      { ...check, time: FILM_DURATION, point: [east, south] },
    ]
    expect(importLinks(linkFile(edges))).toEqual(edges)
  })

  it('applies the per-frame and session limits after deduplication and across imports', () => {
    const controls = Array.from({ length: MAX_POINT_PAIRS }, (_, i) => ({ ...fit, id: 'p' + i }))
    expect(importLinks(linkFile([...controls, mark, other]))).toHaveLength(MAX_POINT_PAIRS + 2)
    expect(() => importLinks(linkFile([...controls, check]))).toThrow(/fit and check/)
    expect(() => mergeLinks(controls, [check])).toThrow(/fit and check/)
    const all = Array.from({ length: 2000 }, (_, i) => ({ ...mark, id: 'a' + i }))
    expect(mergeLinks(all, [all[0]])).toHaveLength(2000)
    expect(() => mergeLinks(all, [other])).toThrow(/2,000/)
    expect(() => read(...Array.from({ length: 2001 }, (_, i) => ({ ...one, id: 'a' + i })))).toThrow(/2,000/)
  })
})
