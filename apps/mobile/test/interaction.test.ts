import { describe, it, expect } from 'vitest'
import {
  fieldSite,
  hitPlaces,
  samePosition,
  mapFrame,
  openBounds,
  panelWidth,
  revealCenter,
} from '@/lib/mapApps/interaction'
import { point, type Place } from '@/lib/mapApps/places'
import { MAP_APPS } from '@/lib/mapApps/catalogue'
import { resultTable, tableInView } from '@/lib/mapApps/resultTable'
import { parseAppState, EMPTY_STATE } from '../src/storage/state'

const row = (title: string, lat: number): Place => ({ title, layer: 'Test', detail: [], geometry: point(3, lat) })
const places = [row('West', 2), row('East', 2), row('North', 8)]
const tap = (n: number) => ({ properties: { row: n } })

describe('map interaction shared by the catalogue', () => {
  it.each(MAP_APPS.map((app) => [app.id] as const))(
    'maps the open panel and selects coincident results in %s',
    async (id) => {
      const frame = mapFrame(400, 800, 0, 400)
      const bounds = await openBounds(frame, [0, 0, 10, 10], async ([x, y]) => [x / 40, 10 - y / 80])
      expect(bounds).toEqual([0, 5, 10, 10])
      expect(tableInView(resultTable(places, places), bounds).rows.map((r) => r.place.title)).toEqual(['North'])
      const hits = hitPlaces(places, [tap(1), tap(1), tap(-1)])
      expect(hits).toEqual([places[1], places[0]])
      expect(samePosition(hits)).toBe(true)
      expect(samePosition(hitPlaces(places, [tap(2), tap(1)]))).toBe(false)
      expect(fieldSite(id, places[0])?.key).not.toEqual(fieldSite(id, places[1])?.key)
      expect(fieldSite(id, JSON.parse(JSON.stringify(places[0])))).toEqual(fieldSite(id, places[0]))
    },
  )
  it('uses a mapped vertex for a shape and retains a local note association after restart', () => {
    const site = fieldSite('parks', {
      ...places[0],
      geometry: {
        type: 'LineString',
        coordinates: [
          [1, 2],
          [3, 4],
        ],
      },
    })!
    expect(site).toMatchObject({ vertex: true, coordinate: [1, 2] })
    const note = {
      id: 'example',
      issueId: null,
      checkId: null,
      note: 'review',
      siteKey: site.key,
      coordinate: site.coordinate,
      source: 'map',
      recordedAt: '2026-04-12T00:00:00Z',
    }
    const state = parseAppState(JSON.stringify({ ...EMPTY_STATE, observations: [note] }))
    expect(state.observations[0].siteKey).toBe(site.key)
    expect(fieldSite('projects', { title: 'Guide', layer: 'Project', detail: [] })).toBeUndefined()
  })
  it('fits a wide panel, considers rotated corners and falls back on projection errors', async () => {
    const side = panelWidth(844, 390)
    expect(side).toBeGreaterThan(300)
    expect(panelWidth(390, 844)).toBe(0)
    const frame = mapFrame(844, 390, side, 12)
    expect(frame.bottom).toBe(390)
    const project = async ([x, y]: [number, number]): Promise<[number, number]> => [(x - y) / 20, (y + x) / 20]
    expect(await openBounds(frame, [-60, -10, 80, 80], project)).toEqual([
      (side - 390) / 20,
      side / 20,
      844 / 20,
      1234 / 20,
    ])
    expect(
      await openBounds(frame, [0, 1, 2, 3], async () => {
        throw Error('unavailable')
      }),
    ).toEqual([0, 1, 2, 3])
    expect(revealCenter(frame, [600, 220], 20)).toBeUndefined()
    expect(revealCenter(frame, [side, 220], 20)).toEqual([390, 195])
    expect(revealCenter(mapFrame(400, 800, 0, 400), [200, 600], 50)).toEqual([200, 632])
  })
})
