import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { ALL_HIKES, hikeFacts, hikeIdentity, readHikeGuide, saveHikes } from './hikes'
import { createLibraryStore, memoryBackend } from './store'
import { libraryGpx } from './gpxExport'
import { itemsFromGpx, itemsToGeoJson, itemsFromGeoJson } from './files'
import { SHARE_ALL } from '../share/privacy'
import { draftSeed, draftTrail, parseTrailPoint, setDraftPoint } from './trailDraft'
import { addItemsToPlan } from '../../maps/outdoors/planLibrary'
import { createEmptyPlan } from '../../maps/outdoors/plan'
import { itemStats } from './stats'
import { returnRoute, trailPlaces } from './trailItems'
import { sameContent } from './hash'
import { MAX_LIST_ITEMS } from './model'

const guide = readHikeGuide(readFileSync('src/lib/library/bc-hikes.zip'))
const loop = guide.search('shane lake', { ...ALL_HIKES, shape: 'Loop' })[0]
const now = () => new Date().toISOString()
const library = () => createLibraryStore(memoryBackend(), { now })
describe('BC hike guide', () => {
  it('preserves full lines, directions, elevation and per-hike stops after whole-area saves', async () => {
    let count = 0
    for (const area of guide.areas.values()) {
      const store = library()
      await saveHikes(store, guide, area)
      const records = await store.records()
      for (const h of area) {
        const { items, places } = guide.detail(h)
        const route = records.items.find((i) => sameContent(i, items[0]))!
        const stops = trailPlaces(route, records)
        const { plan, added } = addItemsToPlan(createEmptyPlan(), [route, route])
        if (
          !route.trail?.ref ||
          itemStats(route)?.heights !== 'estimated' ||
          added !== 1 ||
          JSON.stringify(plan.routes[0].coordinates) !== JSON.stringify(items[0].geometry?.coordinates) ||
          addItemsToPlan(plan, [route]).added ||
          stops.length !== places.length ||
          stops.some(
            (s, i) =>
              s.title !== items[i + 1].title || (places[i][2] != null && !s.notes.includes(places[i][2] + ' km')),
          )
        )
          throw Error(hikeIdentity(h) + ' ' + [route.title, route.trail?.ref, added, stops.length, places.length])
        if (h.returnBy) {
          count++
          expect(returnRoute(route)).toBeUndefined()
          expect(draftTrail('Path', draftSeed(route).points.reverse(), 'Reverse', '', route)).toBeNull()
        }
      }
    }
    expect(count).toBe(3)
  }, 90000)
  it('retains the uphill estimate and direction across formats', async () => {
    const h = guide.index.rows.find((r) => r.title === 'Grouse Grind' && r.returnBy)!
    const saved = await saveHikes(library(), guide, [h])
    const imported = itemsFromGpx(libraryGpx(saved.items, h.title, SHARE_ALL).file!.text, now()).items
    for (const route of [saved.items[0], ...imported, ...itemsFromGeoJson(itemsToGeoJson(saved.items)).items].filter(
      (s) => s.kind === 'route',
    )) {
      expect(route.trail?.oneWay).toBe(h.returnBy)
      expect(route.trail?.terrain?.gain).toBe(800)
    }
    expect(itemStats(saved.items[0])!.hours * 60).toBeCloseTo(148.5, 0)
  })
  it('checks every bundled trip for a usable route, places and terrain profile', () => {
    expect(guide.areas.size).toBe(434)
    expect(new Set(guide.index.rows.map(hikeIdentity)).size).toBe(2960)
    let count = 0
    for (const area of guide.areas.values()) {
      let items = 0
      for (const row of area) {
        const detail = guide.detail(row)
        if (
          !(
            row.metres > 0 &&
            row.gain >= 0 &&
            row.loss >= 0 &&
            detail.profile.length > 1 &&
            detail.profile.every(Number.isFinite) &&
            detail.items[0].geometry?.type === 'LineString' &&
            detail.items.slice(1).every((p) => p.geometry?.type === 'Point')
          )
        )
          throw Error(hikeIdentity(row))
        count++
        items += detail.items.length
      }
      expect(items).toBeLessThanOrEqual(MAX_LIST_ITEMS)
    }
    expect(count).toBe(2960)
  }, 30000)
  it('finds distinct variants and applies filters and estimates consistently', () => {
    expect(
      guide.search(
        'https://www.hikeratlas.com/hikes/canada/british-columbia/cranbrook-hill-greenway/shane-lake',
        ALL_HIKES,
      ),
    ).toContain(loop)
    expect(guide.search('Shane lake', { ...ALL_HIKES, sort: 'Shortest first' }).map((h) => h.metres)).toEqual([
      1600, 4800,
    ])
    expect(
      guide.search('Residence Parking', { ...ALL_HIKES, distance: 'Up to 5 km', climb: 'Up to 200 m' }, loop.slug),
    ).toContain(loop)
    expect(guide.search('shane lake', { ...ALL_HIKES, distance: 'Over 20 km' })).toEqual([])
    expect(loop).toMatchObject({
      title: 'Shane Lake',
      metres: 4800,
      gain: 54,
      loss: 46,
      area: 'Cranbrook Hill Greenway',
    })
    expect(hikeFacts(loop).grade).toContain('unknown')
    expect(hikeFacts(loop, 2).stats[3][1]).not.toEqual(hikeFacts(loop, 5).stats[3][1])
    expect(guide.detail(loop).places[0][1]).toBe(loop.start)
    expect(() => readHikeGuide(new Uint8Array(12))).toThrow()
  })
  it('keeps edited notes, avoids duplicate areas and supports optional places', async () => {
    const store = library()
    const one = await saveHikes(store, guide, [loop], false)
    expect(one.items).toHaveLength(1)
    const area = guide.areas.get(loop.slug)!
    await store.update(one.items[0].id, { notes: 'Lunch here' })
    const first = await saveHikes(store, guide, area)
    const again = await saveHikes(store, guide, area)
    expect(first.list.id).toBe(again.list.id)
    expect(again.items.find((i) => i.id === one.items[0].id)?.notes).toBe('Lunch here')
    expect((await store.records()).lists).toHaveLength(2)
    expect(first.items.filter((i) => i.kind === 'route')).toHaveLength(area.length)
  })
  it('round-trips credits and geometry through GPX and GeoJSON, including private exports', async () => {
    const saved = await saveHikes(library(), guide, [loop])
    const gpx = libraryGpx(saved.items, loop.title, SHARE_ALL).file!.text
    const imported = itemsFromGpx(gpx, now()).items
    expect(imported).toHaveLength(saved.items.length)
    expect(imported.find((i) => i.kind === 'route')?.geometry).toEqual(saved.items[0].geometry)
    for (const item of [...imported, ...itemsFromGeoJson(itemsToGeoJson(saved.items)).items]) {
      expect(item.source?.attribution).toContain('OpenStreetMap contributors')
    }
    const hidden = libraryGpx(saved.items, loop.title, { ...SHARE_ALL, hideNotes: true, places: 'routes-only' }).file!
      .text
    expect(hidden).not.toContain('<wpt')
    expect(hidden).not.toContain('<desc>')
    expect(hidden).toContain('ODbL')
  })
  it('edits a copy in decimal degrees without inventing a return, old stats or a new source', () => {
    const original = guide.detail(loop).items[0]
    const seed = draftSeed(original)
    expect(seed.notes).toBe('')
    const point = parseTrailPoint('53.91, -122.75')!
    expect(point).toEqual([-122.75, 53.91])
    for (const value of ['', '54,', '54, -181', '-91, 80', '1.2, 3, 4', '90 NaN'])
      expect(parseTrailPoint(value)).toBeNull()
    const changed = setDraftPoint(seed.kind, seed.points, point, '3')
    expect(changed[2]).toEqual(point)
    expect(seed.points[2]).not.toEqual(point)
    expect(setDraftPoint('Path', seed.points, point, '-1')).toBe(seed.points)
    expect(setDraftPoint('Viewpoint', seed.points, point, '')).toEqual([point])
    const copy = draftTrail(seed.kind, changed, seed.name, 'Custom directions', original)!
    expect(copy.source).toEqual(original.source)
    expect(copy.tags).not.toContain('loop')
    expect(copy.notes).toBe('Custom directions')
    expect(copy.geometry?.coordinates).toHaveLength(seed.points.length)
  })
})
