/**
 * The road view and the ride take their light from one resolver (`resolveLight`, `src/lib/engines/conditions.ts`). Kept
 * outside both pages, which never import each other.
 */
import { describe, expect, it } from 'vitest'
import type { Conditions } from '@/lib/engines/conditions'
import {
  DEFAULT_ENGINE_ENVIRONMENT,
  engineEnvironment,
  type EngineEnvironmentChoice,
} from './dev-forestry/externalRenderers'
import { treeSunDirection } from './dev-forestry/forest'
import { ROAD_PAGE_LIGHT, roadLight, roadLightNotes } from './dev-forestry/roadLight'
import { FIXED_TREE_SUN } from './dev-forestry/treeLayer'
import { rideConditions, rideEnvironment } from './dev-ski-hills/engineRide'
import { RIDE_DEFAULT_CONDITIONS } from './dev-ski-hills/rideEngines'

const hart = { lng: -122.79, lat: 53.98 }
const revelstoke = { lng: -118.12, lat: 50.96 }
const dawsonCreek = { lng: -120.2, lat: 55.75 }
const today = new Date('2026-11-14T20:12:34Z')

describe('one light for both tools', () => {
  it('gives the road view and the ride the same sun and moment for the same place, date and time', () => {
    for (const place of [hart, revelstoke, dawsonCreek])
      for (const [date, time] of [
        [null, '10:30'],
        ['2026-06-21', '13:00'],
        ['2026-01-20', '16:15'],
        ['2026-03-08', '02:30'],
      ] as const) {
        const road = engineEnvironment({ ...DEFAULT_ENGINE_ENVIRONMENT, date, time }, place, today, 'smartimposter')
        const conditions = rideConditions(
          { ...RIDE_DEFAULT_CONDITIONS, sun: { kind: 'clock', time, date } },
          place,
          today,
        )
        const ride = rideEnvironment(conditions, place, today, 'smartimposter')
        expect(ride.sunPosition).toEqual(road.sunPosition)
        expect([ride.dateTime, ride.utc, ride.timeZone]).toEqual([road.dateTime, road.utc, road.timeZone])
        // And each tool's own picture stands its sun there.
        expect(conditions.sun).toEqual(road.sunPosition)
        const own = roadLight({ ...DEFAULT_ENGINE_ENVIRONMENT, date, time }, place, today)
        expect(treeSunDirection(own)).toEqual(treeSunDirection(road.sunPosition))
      }
  })

  it('sends the ride’s engine the moment of its light: now is the instant, never two in the afternoon', () => {
    const sent = (sun: Conditions['sun']) =>
      rideEnvironment(
        rideConditions({ ...RIDE_DEFAULT_CONDITIONS, sun }, hart, today),
        hart,
        // The day the ride began, long before: a light brings its own moment.
        new Date('2026-05-01T00:00:00Z'),
        'smartimposter',
      )
    expect(sent({ kind: 'now' }).utc).toBe('2026-11-14T20:12:34.000Z')
    expect(sent({ kind: 'clock', time: '10:30', date: '2026-07-01' }).dateTime).toBe('2026-07-01T10:30:00-07:00')
    const hours = (['dusk', 'night'] as const).map((id) => new Date(sent({ kind: 'stated', id }).utc).getTime())
    expect(new Set(hours).size).toBe(2)
    expect(sent({ kind: 'now' }).ground).toBe('snow')
    // The game's own conditions, given without a moment, are of the day the ride began.
    const bare = rideConditions({ ...RIDE_DEFAULT_CONDITIONS, sun: { kind: 'page' } }, hart, today)
    delete bare.moment
    expect(rideEnvironment(bare, hart, today, 'smartimposter').dateTime).toMatch(/^2026-11-14T/)
  })
})

describe('the road view’s light', () => {
  it('sends an engine what it always has: a scene saved before the shared resolver keeps its light', () => {
    // Written by the code before it, on 22 December 2026.
    expect(
      engineEnvironment(
        { ...DEFAULT_ENGINE_ENVIRONMENT, date: '2026-07-15', time: '9:30', ground: 'snow', weather: 'overcast' },
        hart,
        today,
      ),
    ).toEqual({
      type: 'pgmaps-environment',
      dateTime: '2026-07-15T09:30:00-07:00',
      utc: '2026-07-15T16:30:00.000Z',
      timeZone: 'America/Vancouver',
      latitude: 53.98,
      longitude: -122.79,
      sun: 'true',
      sunPosition: { elevationDegrees: 36.54, azimuthDegrees: 104.21 },
      ground: 'snow',
      weather: 'overcast',
      cloudCover: 1,
      windMs: 0,
      look: 'via',
      visibilityKm: 1000,
    })
    const winter: EngineEnvironmentChoice = {
      ...DEFAULT_ENGINE_ENVIRONMENT,
      date: '2026-01-20',
      time: '16:15',
      sun: 'daylight',
      visibilityKm: 300,
      cloudCover: 0.2,
    }
    expect(engineEnvironment(winter, dawsonCreek, today, 'nanite')).toEqual({
      type: 'pgmaps-environment',
      dateTime: '2026-01-20T16:15:00-07:00',
      utc: '2026-01-20T23:15:00.000Z',
      timeZone: 'America/Dawson_Creek',
      latitude: 55.75,
      longitude: -120.2,
      sun: 'daylight',
      sunPosition: { elevationDegrees: 4.99, azimuthDegrees: 222.53 },
      ground: 'bare',
      weather: 'clear',
      cloudCover: 0.2,
      windMs: 0,
      forestLight: { canopyEV: 0, groundEV: 0, floor: null },
      look: 'via',
      visibilityKm: 200,
    })
  })

  it('keeps PGMaps’ trees in their fixed light by default, and names it truly', () => {
    const own = roadLight(DEFAULT_ENGINE_ENVIRONMENT, hart, today, 'fixed')
    expect(own).toMatchObject({ azimuthDegrees: 53.13, elevationDegrees: 53.41 })
    treeSunDirection(ROAD_PAGE_LIGHT).forEach((v, i) => expect(v).toBeCloseTo(FIXED_TREE_SUN[i], 3))
    // Not a time of day here: at its highest in the year the sun this far north is still near the horizon.
    const june = new Date('2026-06-21T20:00:00Z')
    for (let hour = 0; hour < 24; hour++) {
      const sun = roadLight({ ...DEFAULT_ENGINE_ENVIRONMENT, time: `${hour}:00` }, { lng: -123, lat: 49 }, june)
      if (sun.azimuthDegrees < 60) expect(sun.elevationDegrees).toBeLessThan(10)
    }
  })

  it('says where each light stands', () => {
    const fixed = roadLightNotes('fixed', DEFAULT_ENGINE_ENVIRONMENT, dawsonCreek, today)
    expect(fixed.trees).toBe(
      'Fixed: 53° up in the northeast. Other renderers are lit for 14:00 at the site: the sun is 14° up in the south.',
    )
    expect(fixed.engine).toMatch(/^14:00 there: the sun is 14° up in the south\. PGMaps’ own trees keep/)
    const late = { ...DEFAULT_ENGINE_ENVIRONMENT, time: '16:30' }
    const site = roadLightNotes('site', late, dawsonCreek, today)
    expect(site.trees).toBe(`${site.engine} The trees are lit from 12° up.`)
  })
})
