import type { FeatureCollection } from 'geojson'
import { expect, it, vi } from 'vitest'
import { DEFAULT_VIEW, toGeo, type View } from '../cityModel'
import type { CityData, XY } from '../sceneData'
import { makeGround, sceneUniforms } from '../terrain'
import { CONNECTIONS, connectionLines, connectionQuery, insideFrame, readConnections } from '.'
import { connectionKeys } from './kinds'
import { connectionRibbons } from './ribbons'

const frame: Pick<CityData, 'bounds' | 'origin'> = { bounds: [-100, -100, 100, 100], origin: [-122.746, 53.916] }
const line = (path: XY[], properties: Record<string, unknown> = {}) => ({
  type: 'Feature' as const,
  geometry: { type: 'LineString' as const, coordinates: path.map((p) => toGeo(p, frame.origin)) },
  properties,
})

it('asks for nothing until a row is switched on, and only for what is drawn', () => {
  for (const key of connectionKeys) {
    expect(DEFAULT_VIEW.shown[key]).toBe(false)
    for (const source of CONNECTIONS[key].sources) {
      const query = new URL(connectionQuery(source, frame)).searchParams
      expect(query.get('outFields')).toBe(source.installed ?? 'OBJECTID')
      const [west, south, east, north] = query.get('geometry')!.split(',').map(Number)
      expect(west).toBeLessThan(east)
      expect(south).toBeLessThan(north)
    }
  }
})

it('cuts lines at the edge of the model and keeps each part inside', () => {
  const out: XY[] = [
    [-150, 0],
    [0, 0],
    [0, 150],
    [50, 150],
    [50, 50],
  ]
  expect(insideFrame(out, frame.bounds)).toEqual([
    [
      [-100, 0],
      [0, 0],
      [0, 100],
    ],
    [
      [50, 100],
      [50, 50],
    ],
  ])
  expect(
    insideFrame(
      [
        [120, 0],
        [120, 50],
      ],
      frame.bounds,
    ),
  ).toEqual([])
})

it('reads the installation year in UTC and leaves a blank or zero date unknown', () => {
  const path: XY[] = [
    [0, 0],
    [10, 0],
  ]
  const answer: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      line(path, { installdate: Date.UTC(1957, 0, 1) }),
      line(path, { installdate: 0 }),
      line(path, { installdate: null }),
    ],
  }
  expect(connectionLines(answer, frame, 'installdate').map((l) => l.year)).toEqual([1957, null, null])
})

it('refuses a row when one of its services answers with an error', async () => {
  const readJson = vi.fn(async (url: string) => {
    if (url.includes('Storm')) return { error: { code: 500 } }
    if (url.includes('returnCountOnly')) return { count: 1 }
    return {
      type: 'FeatureCollection',
      features: [
        line([
          [0, 0],
          [5, 5],
        ]),
      ],
    }
  })
  await expect(readConnections('services', frame, readJson, new AbortController().signal)).rejects.toThrow()
  const [heat] = await readConnections('districtEnergy', frame, readJson, new AbortController().signal)
  expect(heat.id).toBe('heat')
  expect(heat.lines).toHaveLength(1)
})

it('draws a row when its lines arrive, hides it with its switch and frees it', () => {
  const ground = makeGround({ origin: frame.origin, side: 2, spacing: 200, elevations: [0, 0, 0, 0] })
  const ribbons = connectionRibbons(ground, sceneUniforms())
  const path: XY[] = [
    [0, 10],
    [20, 10],
  ]
  const connections = { districtEnergy: [{ id: 'heat', lines: [{ path, year: null }] }] }
  ribbons.update(connections)
  ribbons.update(connections)
  expect(ribbons.group.children).toHaveLength(1)
  const shown = (view: Partial<View>, on = true) => {
    ribbons.show({ ...DEFAULT_VIEW, ...view, shown: { ...DEFAULT_VIEW.shown, districtEnergy: on } }, null)
    return ribbons.group.children[0].visible
  }
  expect(shown({})).toBe(true)
  expect(shown({ mode: 'surface' })).toBe(false)
  expect(shown({}, false)).toBe(false)
  ribbons.dispose()
  expect(ribbons.group.children).toHaveLength(0)
})
