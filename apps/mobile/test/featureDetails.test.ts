import { expect, it } from 'vitest'
import { MAP_APPS } from '@/lib/mapApps/catalogue'
import { featureDetails, destinationFor, resultSubtitle } from '@/lib/mapApps/featureDetails'
import { point, type Place } from '@/lib/mapApps/places'

const place: Place = {
  title: 'Sample',
  layer: 'Parks',
  detail: ['First', 'Second', 'Third'],
  geometry: point(-122, 53),
}

it('keeps all detail fields accessible and presents a useful summary across the catalogue', () => {
  for (const { id } of MAP_APPS) {
    const info = featureDetails(id, place)
    expect(info.title, id).toBe(place.title)
    expect(resultSubtitle(id, place), id).not.toBe('')
    if (id !== 'food')
      for (const line of place.detail)
        expect([info.subtitle, ...info.primary, ...info.more].join(' '), id).toContain(line)
  }
})

it('routes only to visitor destinations, including mixed Explorer layers and legacy chargers', () => {
  for (const layer of ['Food', 'Stops', 'Amenities', 'Parks'])
    expect(destinationFor({ ...place, layer })).toMatchObject({ lng: -122, lat: 53 })
  for (const layer of [
    'Routes',
    'Reports',
    'Chargers',
    'Monitoring sites',
    'Properties',
    'Facilities',
    'Water systems',
    'Wells',
    'Trees',
    'ParcelMap',
  ])
    expect(destinationFor({ ...place, layer })).toBeUndefined()
  const ev = { ...place, layer: 'Chargers', detail: ['City', 'Network', 'public', 'CCS'] }
  expect(destinationFor(ev)).toMatchObject({ lng: -122, lat: 53 })
  expect(
    destinationFor({ ...ev, facts: { charger: { access: 'private', connectors: [], fast: null, level2: 1 } } }),
  ).toBeUndefined()
  expect(destinationFor({ ...place, geometry: point(200, 53) })).toBeUndefined()
  expect(
    destinationFor({
      ...place,
      layer: 'Trails',
      geometry: {
        type: 'LineString',
        coordinates: [
          [1, 2],
          [2, 3],
        ],
      },
    }),
  ).toMatchObject({ lat: 2, lng: 1, hint: expect.stringContaining('segment') })
  expect(
    destinationFor({
      ...place,
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [1, 1],
            [3, 1],
            [3, 3],
            [1, 1],
          ],
        ],
      },
    }),
  ).toMatchObject({ lat: 2, lng: 2, hint: expect.stringContaining('centre') })
})

it('keeps the displayed metric first, separates history and highlights useful fields', () => {
  const area = {
    ...place,
    layer: 'Census areas',
    detail: ['Population · 520', 'Dwellings · 300', 'People per km² · 20'],
  }
  expect(featureDetails('census', area, undefined, 'Current metric')).toMatchObject({
    primary: ['Current metric', 'Population · 520', 'People per km² · 20'],
    more: ['Dwellings · 300'],
  })
  expect(featureDetails('assessment', { ...place, detail: ['Assessed ($) · 450000'] }).primary).toEqual([
    'Assessed · $450,000',
  ])
  const air = featureDetails('air', { ...place, detail: ['2026-01-01', 'PM2.5 · 4 µg/m³'] }, 0.5)
  expect(air.primary).toEqual(['PM2.5 · 4 µg/m³'])
  expect(air.subtitle).toBe('2026-01-01 · 500 m away')
  expect(featureDetails('canue', place).more).toEqual(['Second', 'Third'])
  const stop = { ...place, layer: 'Stops', detail: ['Stop 12', 'Shelter or exchange', '8 scheduled weekday trips'] }
  expect(featureDetails('explorer', stop)).toEqual(featureDetails('transit', stop))
  expect(featureDetails('transit', stop).primary[0]).toContain('weekday trips')
})
