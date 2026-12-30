import { readFileSync } from 'node:fs'
import { sunPosition } from '@pgmaps/geo-toolkit/calculations/astronomy'
import { describe, it, expect } from 'vitest'
import {
  DEFAULT_VIEW,
  home,
  elevationAt,
  toGeo,
  fromGeo,
  daylight,
  sectionOf,
  presetPose,
  pathLength,
  inventoryYears,
  mainInventory,
  networkOf,
  type Relief,
  type View,
  type Selection,
} from './cityModel'
import { makeSearch, isShown, itemTitle, focusOf } from './features'
import { startFrom, sharedView } from './position'
import type { CityData, XY } from './sceneData'
import { checkSheets } from './state/scene'
import { checkArchive } from './history'
import { withParcelYears } from './parcelYears'

const municipal: CityData = JSON.parse(readFileSync(new URL('./downtown.json', import.meta.url), 'utf8'))
// Exercise both date bounds even when a deployment omits the assessment supplement.
const data = withParcelYears(municipal, {
  asOf: municipal.asOf,
  outlines: municipal.buildings.length,
  pairs: municipal.buildings
    .filter((b) => !b.name && b.area > 50)
    .slice(0, 3)
    .map((b, i) => [b.id, [1914, 2003, 2025][i]]),
})
const relief: Relief = JSON.parse(readFileSync(new URL('./relief.json', import.meta.url), 'utf8'))
const grid: Relief = { origin: data.origin, side: 3, spacing: 20, elevations: [1, 2, 3, 4, 5, 6, 7, 8, 9] }
const search = makeSearch(data)
const hall = search('city hall')[0]
const dated: Selection = { kind: 'buildings', index: data.buildings.findIndex((b) => b.year !== null && b.year > 2001) }
const water: Selection = { kind: 'main', index: data.mains.findIndex((m) => networkOf(m) === 'water') }
const restore = (text: string) => startFrom(data, new URLSearchParams(text))

describe('Prince George scene coordinates and light', () => {
  it('skips a shared age filter when the optional supplement is absent', () => {
    expect(startFrom(municipal, new URLSearchParams('built=1946&colour=year')).view).toMatchObject({
      through: null,
      colourYears: false,
    })
  })
  it('replays reported installation years independently of parcel dates and the earlier outlines', () => {
    const years = inventoryYears(municipal.mains)
    expect(years[0]).toEqual({ x: 1955, y: 41, through: 41 })
    expect(years.at(-1)).toMatchObject({ x: 2025, through: 5300 })
    const { view } = restore('installed=1955&built=2003&colour=year&split=53')
    expect(view).toMatchObject({ mode: 'overview', installed: 1955, through: null, colourYears: false, split: null })
    const drawn = data.mains.filter((_, index) => isShown(data, view, { kind: 'main', index }))
    expect(drawn.filter((m) => m.year === null)).toHaveLength(6)
    expect(drawn.filter((m) => m.kind === 'water' && m.year === 1955)).toHaveLength(41)
    expect(drawn).toHaveLength(47)
    const future: Selection = { kind: 'main', index: data.mains.findIndex((m) => m.year === 1956) }
    const link = sharedView(data, home, { ...view, mode: 'lens' }, future)
    expect(link.has('pick')).toBe(false)
    expect(startFrom(municipal, link).view).toMatchObject({ installed: 1955, mode: 'lens' })
    expect(isShown(data, restore('installed=1956').view, future)).toBe(true)
    expect(isShown(data, restore('mode=surface&installed=1956').view, future)).toBe(false)
    for (const date of ['1954', '1956.1', '2026', '']) expect(restore('installed=' + date).view.installed).toBeNull()
  })
  it('does not substitute current issues if completion dates are unavailable when reopening a link', () => {
    const records = [
      { index: 0, year: 2012, type: 'Duplex' },
      { index: 1, year: 2026, type: 'Commercial' },
    ]
    const edition = { ...municipal, completions: { records, citywide: 2, asOf: municipal.asOf } }
    const v = startFrom(edition, new URLSearchParams('completed=2012&split=25&colour=year')).view
    expect(v).toMatchObject({
      completed: 2012,
      installed: null,
      through: null,
      colourYears: false,
      split: null,
      mode: 'surface',
    })
    expect(v.shown.completions).toBe(true)
    const narrow = { ...v, shown: { ...v.shown, places: false } }
    expect(isShown(edition, narrow, { kind: 'addresses', index: 0 })).toBe(true)
    expect(isShown(edition, narrow, { kind: 'addresses', index: 1 })).toBe(false)
    const shared = sharedView(edition, home, { ...v, shown: { ...v.shown, permits: true } }, null)
    expect(shared.get('layers')?.split(',')).not.toContain('permits')
    shared.set('layers', 'places,permits,completions')
    const missing = startFrom(municipal, shared).view
    expect(missing).toMatchObject({ completed: null, shown: { completions: false, permits: false } })
    const off = sharedView(edition, home, { ...v, shown: { ...v.shown, completions: false } }, null)
    expect(startFrom(edition, off).view.shown.completions).toBe(false)
  })
  it('uses the City subtype independently of diameter, restoring only visible classes', () => {
    const mains = data.mains.filter((m) => m.kind === 'water')
    expect(mains.filter((m) => networkOf(m) === 'transmission')).toHaveLength(85)
    expect(mains.filter((m) => networkOf(m) === 'water')).toHaveLength(1132)
    expect(networkOf({ ...mains[0], waterClass: 'other', diameter: 1000 })).toBe('otherWater')
    expect(networkOf({ ...mains[0], waterClass: undefined })).toBe('otherWater')
    const trunk: Selection = { kind: 'main', index: data.mains.findIndex((m) => networkOf(m) === 'transmission') }
    const { view } = restore('mode=overview&layers=transmission')
    expect(isShown(data, view, trunk)).toBe(true)
    expect(isShown(data, view, water)).toBe(false)
    const q = sharedView(data, home, view, trunk)
    expect(q.get('pick')).toMatch(/^water-\d+$/)
    expect(restore(q.toString()).selection).toEqual(trunk)
    q.set('layers', 'water')
    expect(restore(q.toString()).selection).toBeNull()
  })
  it('reports filtered path lengths and includes undated sections in the total', () => {
    const summary = mainInventory(data.mains)
    for (const entry of summary) {
      const runs = data.mains.filter((m) => networkOf(m) === entry.kind)
      for (const through of [1955, 1990, 2025, null]) {
        const length = runs
          .filter((m) => through === null || m.year === null || m.year <= through)
          .reduce((n, m) => n + pathLength(m.path), 0)
        expect(entry.kilometres(through)).toBeCloseTo(length / 1000, 6)
      }
    }
  })
  it('retains gaps on the parcel-year axis and keeps unknown years out of the bars', () => {
    expect(inventoryYears([{ year: null }])).toEqual([])
    const table = inventoryYears([1952, null, 1950, 1950].map((year) => ({ year })))
    expect(table).toEqual([
      { x: 1950, y: 2, through: 2 },
      { x: 1951, y: 0, through: 2 },
      { x: 1952, y: 1, through: 3 },
    ])
    const real = inventoryYears(data.buildings)
    expect(real.at(-1)?.through).toEqual(data.buildings.filter((b) => b.year !== null).length)
  })
  it('shares the same extent, centre, axes and size across the two editions', () => {
    expect(checkSheets(data, relief).grid).toBe(relief)
    expect(() => checkSheets(data, { ...relief, side: 200 })).toThrow()
    expect(() => checkSheets(data, { ...relief, origin: [-123, 52] })).toThrow()
    expect(() => checkSheets(data, { ...relief, spacing: 10 })).toThrow()
    expect(relief.elevations.every((n) => n > 500 && n < 750)).toBe(true)
    for (const point of [[-2000, 2000], home.at, focusOf(data, hall)] as XY[]) {
      const xy = fromGeo(toGeo(point, data.origin), data.origin)
      for (const k of [0, 1]) expect(xy[k]).toBeCloseTo(point[k], 6)
    }
  })
  it('interpolates bilinearly, including all four outer edges', () => {
    expect(elevationAt(grid, [-20, -20])).toBe(1)
    expect(elevationAt(grid, [20, 20])).toBe(9)
    expect(elevationAt(grid, [-20, 20])).toBe(7)
    expect(elevationAt(grid, [20, -20])).toBe(3)
    expect(elevationAt(grid, [0, 0])).toBe(5)
    expect(elevationAt(grid, [10, 10])).toBe(7)
    expect(elevationAt(grid, [20, 32])).toBe(9)
  })
  it('samples the full section, reverses grade and preserves both endpoints', () => {
    const ends = [
      [0, -20],
      [0, 20],
    ].map((p) => toGeo(p as XY, grid.origin))
    const a = sectionOf(grid, ends)!
    expect(a.length).toBeCloseTo(40, 0)
    expect(a.points[0].y).toBeCloseTo(2, 4)
    expect(a.points.at(-1)?.y).toBeCloseTo(8, 4)
    expect(a.grade).toBeCloseTo(15, 0)
    expect(a.descent).toBeCloseTo(0)
    const b = sectionOf(grid, [...ends].reverse())!
    expect(b.descent).toBeCloseTo(a.ascent, 4)
    expect(b.grade).toBeCloseTo(-a.grade, 4)
    expect(sectionOf(grid, [ends[0], ends[0]])).toBeNull()
    expect(sectionOf(grid, [])).toBeNull()
    expect(
      pathLength([
        [1, 1],
        [4, 5],
        [1, 1],
      ]),
    ).toBe(10)
  })
  it('resolves civil times on a historical clock-change day without shifting the morning preview', () => {
    const date = daylight(Date.parse('2025-03-09T17:30:00Z'), data.origin)
    expect(date.actual.clock).toBe('10:30')
    const [lon, lat] = data.origin
    for (const [minute, iso] of [
      [60, '2025-03-09T09:00:00Z'],
      [240, '2025-03-09T11:00:00Z'],
    ] as const)
      expect(date.preview(minute)).toMatchObject(sunPosition(new Date(iso), lat, lon))
    expect(date.preview(150)).toMatchObject({
      ...sunPosition(new Date('2025-03-09T10:30:00Z'), lat, lon),
      minute: 210,
      clock: '03:30',
    })
    expect(date.actual.clock).toBe('10:30')
  })
  it('previews the same local day in Prince George, including across UTC midnight', () => {
    const instant = Date.parse('2026-06-21T02:05:00Z')
    const day = daylight(instant, data.origin)
    const live = day.actual
    expect(live.day).toBe('2026-06-20')
    expect(live.clock).toBe('19:05')
    expect(day.preview(0).altitude).toBeLessThan(0)
    const noon = day.preview(720)
    expect(noon.altitude).toBeGreaterThan(50)
    expect(noon.clock).toBe('12:00')
    expect(day.preview(1439).clock).toBe('23:59')
    expect(noon.sunrise).toBe(live.sunrise)
    expect(noon.sunset).toBe(live.sunset)
  })
})
describe('Finding, filtering and sharing features', () => {
  it('uses distinct inventory keys and rejects absent or hidden archive picks', () => {
    const input = JSON.parse(readFileSync(new URL('./history/odb-v3.json', import.meta.url), 'utf8'))
    const frame = { ...data, archive: checkArchive(input, data).buildings }
    const view: View = { ...DEFAULT_VIEW, mode: 'surface', split: 67 }
    const item: Selection = { kind: 'archive', index: 12 }
    const link = sharedView(frame, home, view, item)
    expect(link.get('pick')).toBe('odb3-' + frame.archive[item.index].id)
    expect(startFrom(frame, link)).toEqual({ view, camera: home, selection: item })
    expect(startFrom(data, link).selection).toBeNull()
    expect(itemTitle(frame, item)).toMatch(/ODB v3/)
    expect(focusOf(frame, item)).toBe(frame.archive[item.index].at)
    for (const value of ['0', '-1', '101', '0.2', 'NaN']) {
      link.set('split', value)
      expect(startFrom(frame, link).selection).toBeNull()
    }
    link.set('split', '100')
    expect(isShown(frame, startFrom(frame, link).view, hall)).toBe(false)
    link.set('built', '1983')
    expect(startFrom(frame, link).view.split).toBeNull()
  })
  it('ranks named features and civic addresses with abbreviation and punctuation support', () => {
    expect(hall.kind).toBe('buildings')
    expect(itemTitle(data, hall)).toContain('City Hall')
    expect(search('1100 patricia')[0]).toEqual(hall)
    expect(search('5th ave')).toEqual(search('5TH AVENUE'))
    expect(search('5th ave').length).toBeGreaterThan(0)
    expect(search('Lheidli T’enneh')[0]).toBeDefined()
    expect(search('')).toHaveLength(8)
    expect(search('zzz this location does not exist')).toHaveLength(0)
  })
  it('does not silently treat unknown parcel years as modern or hide utility records on the wrong network', () => {
    expect(isShown(data, { ...DEFAULT_VIEW, through: 1995 }, dated)).toBe(false)
    expect(isShown(data, { ...DEFAULT_VIEW, through: 1995 }, hall)).toBe(true)
    expect(isShown(data, { ...DEFAULT_VIEW, mode: 'surface' }, water)).toBe(false)
    expect(isShown(data, { ...DEFAULT_VIEW, shown: { ...DEFAULT_VIEW.shown, water: false } }, water)).toBe(false)
    expect(isShown(data, { ...DEFAULT_VIEW, mode: 'overview' }, water)).toBe(true)
  })
  it('round trips a link with the camera, point, selection, individual layers, year and light', () => {
    const view: View = {
      ...DEFAULT_VIEW,
      mode: 'overview',
      radius: 1000,
      locked: [123.45, -700],
      minute: 300,
      shown: { ...DEFAULT_VIEW.shown, trees: false, flood: true },
      through: 1976,
      colourYears: true,
    }
    for (const item of [hall, water, { kind: 'roads', index: 1 }] as Selection[]) {
      const url = sharedView(data, home, view, item)
      expect(startFrom(data, url)).toEqual({ camera: home, view, selection: item })
    }
    const off = restore('layers=none')
    expect(Object.values(off.view.shown).some(Boolean)).toBe(false)
    expect(restore(sharedView(data, home, off.view, hall).toString())).toEqual(off)
  })
  it('restores a cutaway away from the camera without pinning it or moving the camera', () => {
    const lens: XY = [742.4, -191.2]
    const query = sharedView(data, home, DEFAULT_VIEW, water, lens)
    expect(query.get('pin')).toBeNull()
    expect(restore(query.toString())).toEqual({ camera: home, view: DEFAULT_VIEW, selection: water, lens })
    expect(sharedView(data, home, DEFAULT_VIEW, water, home.at).has('lens')).toBe(false)
    const pin: View = { ...DEFAULT_VIEW, locked: [34, 51] }
    const locked = sharedView(data, home, pin, water, lens)
    expect(locked.get('pin')).toBe('34,51')
    expect(locked.has('lens')).toBe(false)
    expect(restore('mode=surface&lens=20,40').lens).toBeUndefined()
    expect(restore('pin=20,40&lens=60,80').lens).toBeUndefined()
    expect(restore('lens=2001,10').lens).toBeUndefined()
    expect(restore('lens=14,').lens).toBeUndefined()
  })
  it('rejects stale indices, bad values and impossible camera geometry without a partial move', () => {
    const bad =
      'camera=-2001,48,129,35,156&r=0&colour=other&mode=bogus&built=2098&light=1440&pin=,2&layers=bad,roads&pick=places-1-2001-01-01'
    expect(restore(bad)).toEqual({ camera: home, view: DEFAULT_VIEW, selection: null })
    expect(restore('camera=1,2,NaN,30,560').camera).toEqual(home)
    expect(restore('camera=1,2,289,0,560').camera).toEqual(home)
    expect(restore('camera=1,2,289,30,5').camera).toEqual(home)
    expect(restore('pick=storm--77').selection).toBeNull()
    expect(restore('layers=parks&pick=b-' + data.buildings[hall.index].id).selection).toBeNull()
    expect(restore('pick=b-' + data.buildings[dated.index].id + '&built=1950').selection).toBeNull()
    expect(restore('camera=1,2,289,30,560').camera.at).toEqual([1, 2])
  })
  it('has a real top view, inspection preset and reproducible home', () => {
    const street = presetPose('street', home)
    expect(street.distance).toBeLessThan(presetPose('drone', home).distance)
    expect(presetPose('top', street).bearing).toBe(0)
    expect(presetPose('top', street).pitch).toBeLessThan(1)
    expect(presetPose('home', street)).toEqual(home)
  })
})
