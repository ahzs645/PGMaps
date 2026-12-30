import { describe, expect, it } from 'vitest'
import { filmAt, legs, replayAt } from './core/route'
import { distanceOnRide, miles, placeOnRide, profileForRide, rideLength } from './core/tripProfile'
import { stops, FILM_DURATION } from './core/trip'
import { routeShot } from './core/observations'
import { filmNote, sceneSky } from './core/film'

describe('Reconstructed ride', () => {
  it('measures riding lines only, excluding unlocated cuts and trucks', () => {
    const profile = profileForRide((lng, lat) => lat * 2 + lng)
    expect(miles(rideLength)).toBe('514 mi')
    expect(profile.length).toBeGreaterThan(1600)
    expect(profile[0].x).toBe(0)
    expect(profile.at(-1)?.x).toBe(rideLength)
    expect(profile.every(({ x, y }, i) => Number.isFinite(x + y) && (!i || x >= profile[i - 1].x))).toBe(true)
    expect(placeOnRide(-1).time).toBe(132)
    expect(placeOnRide(rideLength * 2).time).toBe(2263)
    for (const [index, leg] of legs.entries()) {
      const begin = distanceOnRide({ index, fraction: 0 })
      const end = distanceOnRide({ index, fraction: 1 })
      expect(end - begin).toBeCloseTo(leg.transfer ? 0 : leg.metres, 5)
    }
  })
  it('maps the distance cursor back to the film, including holds and jumps in the edit', () => {
    for (const [index, { transfer, metres }] of legs.entries()) {
      if (transfer || !metres) continue
      const stop = stops[index]
      for (const fraction of [0.08, 0.26, 0.39, 0.4, 0.47, 0.51, 0.85, 0.99]) {
        const d = distanceOnRide({ index, fraction })
        const { loc, time } = placeOnRide(d)
        expect(loc.index, stop.id).toBe(index)
        expect(loc.fraction, stop.id).toBeCloseTo(fraction)
        const next = replayAt(time)
        expect(next.index, stop.id).toBe(index)
        expect(next.fraction, stop.id).toBeCloseTo(
          ['mina', 'table', 'tonopah', 'cemetery', 'sand'].includes(stop.id) ? 1 : fraction,
        )
      }
    }
    for (let t = 0; t <= FILM_DURATION; t += 0.5) {
      const location = replayAt(t)
      const seek = placeOnRide(distanceOnRide(location))
      if (![location.lng, location.lat, location.heading, seek.time].every(Number.isFinite))
        throw new Error('Invalid position at ' + t)
      if (location.moving) expect(filmAt(location.index, location.fraction), String(t)).toBeCloseTo(t)
    }
  })
})
describe('Chapter cuts and frame subjects', () => {
  it('ties road views and cuts to their own frame while keeping the travel order', () => {
    expect(replayAt(843)).toMatchObject({ lng: -119.0174, lat: 38.6543 })
    expect(replayAt(2082)).toMatchObject({ lng: -115.7644, lat: 36.0041 })
    expect(replayAt(996).index).toBeGreaterThan(replayAt(992).index)
    expect(replayAt(1001).index).toBeGreaterThan(replayAt(1021).index)
    expect(replayAt(1001)).toMatchObject({ stop: { id: 'table' }, moving: false })
    expect(sceneSky(replayAt(995), 995)).toBe('night')
    expect(sceneSky(replayAt(996), 996)).toBe('morning')
    expect(replayAt(1260)).toMatchObject({ lng: -116.91478, lat: 37.10903 })
    expect(replayAt(1263)).toMatchObject({ stop: { id: 'sand' }, moving: false })
    expect(replayAt(1275)).toMatchObject({ lng: -116.72583, lat: 36.9371 })
  })
  it('respects the subject even when the continuous track is already moving', () => {
    expect(routeShot(1100, 'clown', false)?.id).toBe('cemetery')
    expect(routeShot(1100, 'clown', true)?.id).toBe('clown')
    expect(routeShot(1386, 'rice', false)?.id).toBe('return')
    expect(routeShot(1038, 'ore', false, 'ref-1038-playa')?.key).toBe('ref-1038-playa')
  })
  it('keeps the time corrections, overnight scenes and garage flashback separate', () => {
    expect(filmNote(1285).day).toBe('Day 10')
    expect(filmNote(1286).day).toBe('Day 17')
    expect(sceneSky(replayAt(1404), 1404)).toBe('night')
    expect(sceneSky(replayAt(1442), 1442)).toBe('morning')
    expect(filmNote(2395.59).held).toBe(true)
    expect(replayAt(2395.6).stop.id).toBe('luxor')
    expect(filmNote(2395.6).held).toBe(false)
    expect(replayAt(2400.3).stop.id).toBe('vegas')
    expect(filmNote(2458.6).held).toBe(true)
  })
})
