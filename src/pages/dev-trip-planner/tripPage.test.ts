import { describe, expect, it } from 'vitest'
import { NOT_OPEN, TRIP_LAYERS, searchLayers, toggleLayer, tripLayer } from './catalogue'
import { databcTiles, styledLayer } from './databcStyle'
import { auroraAt, eventWords } from './loaders'
import { PLACE_KINDS, placesWithin, searchKinds } from './places'
import { freshTrip, parseSavedTrip, readTripView, writeTripView } from './savedTrip'

describe('the layers', () => {
  const timed = TRIP_LAYERS.filter(({ draw }) => draw.kind === 'timed').map(({ id }) => id)

  it('names each once and says where it comes from', () => {
    const ids = [...TRIP_LAYERS.map(({ id }) => id), ...PLACE_KINDS.map(({ id }) => `place-${id}`)]
    expect(new Set(ids).size).toBe(ids.length)
    for (const { source, shows, updated } of TRIP_LAYERS) expect(source && shows && updated).toBeTruthy()
    expect(NOT_OPEN).toContain('no open source for BC')
  })
  it('lets one timed layer hold the time slider', () => {
    expect(timed.length).toBeGreaterThan(1)
    expect(toggleLayer(['burns', timed[0]], timed[1])).toEqual(['burns', timed[1]])
    expect(toggleLayer(['burns', timed[0]], timed[0])).toEqual(['burns'])
    expect(toggleLayer([timed[0]], 'burns')).toEqual([timed[0], 'burns'])
  })
  it('finds a layer or a place by any of its words', () => {
    expect(searchLayers('burn').map(({ id }) => id)).toContain('burns')
    expect(searchLayers('weather wind').map(({ id }) => id)).toContain('wind')
    expect(searchLayers('zeppelin')).toEqual([])
    expect(searchKinds('camp').map(({ id }) => id)).toContain('camping')
  })
})

describe('the style sent to DataBC', () => {
  it('draws only the named records, with their text escaped', () => {
    const style = styledLayer('A.B', [{ where: { field: 'KIND', is: ['a & b', 'c'] }, stroke: '#ff0000', width: 2 }])
    expect(style).toContain('<Name>pub:A.B</Name>')
    expect(style).toContain('<ogc:Or>')
    expect(style).toContain('a &amp; b')
    expect(style).not.toContain('PolygonSymbolizer')
  })
  it('keeps the tile box for MapLibre to fill in', () => {
    const url = databcTiles('A.B', [{ fill: '#00ff00' }], 'YEAR > 2015')
    expect(url).toContain('BBOX={bbox-epsg-3857}')
    expect(url).toContain('CQL_FILTER=YEAR%20%3E%202015')
  })
})

describe('the live reads', () => {
  it('keeps what a road event says and drops when it was typed', () => {
    expect(eventWords('Highway 1. Compact snow.  Last update Tue Dec 22 at 9:00 PM PST.')).toBe(
      'Highway 1. Compact snow',
    )
    const long = eventWords('word '.repeat(60))
    expect(long.length).toBeLessThanOrEqual(110)
    expect(long.endsWith('…')).toBe(true)
  })
  it('reads the aurora between its whole degrees, across the date line', () => {
    const values = new Uint8Array(360 * 181)
    values[(60 + 90) * 360 + 359] = 40
    const grid = { values, forecastFor: '' }
    expect(auroraAt(grid, -1, 60)).toBe(40)
    expect(auroraAt(grid, -0.5, 60)).toBe(20)
    expect(auroraAt(grid, -1, 60.5)).toBe(20)
  })
  it('counts the places in view', () => {
    const at = (id: string, longitude: number, latitude: number) => ({ id, name: id, detail: '', longitude, latitude })
    expect(placesWithin([at('in', -123, 54), at('out', -130, 54)], [-124, 53, -122, 55]).map(({ id }) => id)).toEqual([
      'in',
    ])
  })
})

describe('what is kept', () => {
  it('reads back a saved trip whole', () => {
    const saved = { ...freshTrip(), vehicle: 'car' }
    saved.trip = { ...saved.trip, name: 'North' }
    expect(parseSavedTrip(JSON.stringify(saved))).toEqual(saved)
  })
  it('falls back to the example for anything else', () => {
    for (const text of [null, '', '{', '[]', '{"trip":{"name":"x","startDate":"soon","stops":[]},"vehicle":"boat"}'])
      expect(parseSavedTrip(text)).toEqual(freshTrip())
  })
  it('reads an address and writes it back, leaving the rest of it alone', () => {
    const view = readTripView(
      '?layers=burns,nothing,temperature,wind&places=camping,camping&basemap=outlined&open=layers',
    )
    expect(view).toEqual({ layers: ['burns', 'wind'], places: ['camping'], basemap: 'outlined', open: 'layers' })
    expect(tripLayer('nothing')).toBeUndefined()
    expect(writeTripView('?tbl=1&layers=fog', { ...view, panel: false })).toBe(
      'tbl=1&layers=burns,wind&places=camping&basemap=outlined',
    )
    expect(writeTripView('', { layers: [], places: [], basemap: 'map', panel: false })).toBe('')
  })
})
