import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GUIDE, joinStops, readRoutes, stopKind, type StopFeed } from './network'
import type { TransitStop } from '@/maps/scorebuilder/hooks/useTransitData'

const city: TransitStop = {
  id: '105002',
  name: 'Downtown Exchange Bay A',
  longitude: -122.74733,
  latitude: 53.91313,
  accessible: true,
  hasShelter: true,
  status: 'ACT',
  subtype: 4,
  frequent: false,
  weekdayTrips: 0,
  serviceSpanHours: 0,
}

describe('Prince George transit snapshots', () => {
  it('keeps the regional route to Prince George, excludes unrelated service, and matches the system guide', () => {
    const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
    expect(new Set(shapes.map((s) => s.id))).toEqual(new Set(GUIDE.map((r) => r.id)))
    expect(shapes.some((s) => s.id === '161')).toBe(true)
    expect(shapes.some((s) => s.id === '162')).toBe(false)
  })
  it('assigns services by ID, groups exchange bays and leaves unknown city inventory fields unset', () => {
    const feed: StopFeed = JSON.parse(
      readFileSync('public/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson', 'utf8'),
    )
    const { stops, exchanges } = joinStops([city, { ...city, id: 'unmatched', name: 'Another stop' }], feed)
    expect(exchanges.map((e) => e.name)).toEqual([
      'Downtown',
      'Hart',
      'Nicholson',
      'Pine Centre',
      'Spruceland',
      'UNBC',
      'Westgate',
    ])
    const downtown = exchanges[0]
    expect(downtown.stops).toHaveLength(3)
    expect(downtown.stops[0]).toMatchObject({ id: '105002', routes: ['10', '15', '46', '47'], city })
    expect(downtown.stops[1].city).toBeUndefined()
    expect(stopKind(downtown.stops[1])).toBe('shelter')
    expect(stops.find((s) => s.id === 'unmatched')?.routes).toEqual([])
    expect(stops.some((s) => s.routes.includes('162'))).toBe(false)
  })
  it('can display the city inventory if the service feed is unavailable', () => {
    expect(joinStops([city], null).exchanges[0]).toMatchObject({ name: 'Downtown', routes: [] })
    expect(readRoutes(null)).toEqual([])
  })
})
