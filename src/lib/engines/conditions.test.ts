import { describe, expect, it } from 'vitest'
import { NO_HAZE_KM } from './environment'
import {
  conditionsEnvironment,
  lightAt,
  lightColours,
  lightEnvironment,
  momentOfSun,
  moonFor,
  MOON_STRENGTH,
  parseConditions,
  resolveLight,
  STATED_SUNS,
  sunChosen,
  sunFor,
  sunFromKey,
  sunKey,
  type Conditions,
  type PageLight,
} from './conditions'

const place = { lng: -122.79, lat: 53.98 }
const today = new Date('2026-12-16T20:00:00Z')
const page: PageLight = {
  azimuthDegrees: 50,
  elevationDegrees: 8,
  sunColour: [1, 0.55, 0.29],
  skyColour: [0.55, 0.45, 0.82],
}
// A still scene's plain light: a time on the place's clock.
const still: Conditions = {
  sun: { kind: 'clock', time: '14:00' },
  weather: 'clear',
  cloudCover: 0,
  visibilityKm: NO_HAZE_KM,
}
const clear: Conditions = { sun: { kind: 'page' }, weather: 'clear', cloudCover: 0, visibilityKm: 12 }

describe('the light a page shows', () => {
  it('is the page’s own light, untouched, by default', () => {
    expect(resolveLight(clear, { place, today, page })).toEqual({
      azimuthDegrees: 50,
      elevationDegrees: 8,
      sunColour: page.sunColour,
      skyColour: page.skyColour,
      weather: 'clear',
      cloudCover: 0,
      visibilityKm: 12,
      ground: 'bare',
      moment: momentOfSun(page, place, today),
      nightLight: moonFor(page),
    })
  })

  it('places the sun from the place’s clock, and sends an engine that sun', () => {
    const light = resolveLight({ ...clear, sun: { kind: 'clock', time: '12:00' } }, { place, today, page })
    const { sunPosition, dateTime } = lightEnvironment(light, place)
    expect(sunPosition).toEqual({ elevationDegrees: light.elevationDegrees, azimuthDegrees: light.azimuthDegrees })
    expect(dateTime).toMatch(/^2026-12-16T12:00:00-0[78]:00$/)
    // Midwinter noon at 54° N: low, and to the south. How far from due south depends on the machine's time-zone
    // data: British Columbia's clock is an hour later where the data has its year-round daylight time.
    expect(light.elevationDegrees).toBeGreaterThan(8)
    expect(light.elevationDegrees).toBeLessThan(15)
    expect(Math.abs(light.azimuthDegrees - 180)).toBeLessThan(25)
  })

  it('puts the real sun of this moment over the place, whatever the machine’s time zones say', () => {
    const now = { ...clear, sun: { kind: 'now' } } as const
    // Solar noon at Prince George on the winter solstice: the sun due south, 90 − 53.98 − 23.44 = 12.6° up.
    const noon = resolveLight(now, { place, today: new Date('2026-12-21T20:09:30Z'), page })
    expect(noon.azimuthDegrees).toBeCloseTo(180, 0)
    expect(noon.elevationDegrees).toBeCloseTo(12.6, 1)
    // The same moment stands elsewhere in the sky over another place, and it moves with the minutes.
    const revelstoke = resolveLight(now, {
      place: { lng: -118.12, lat: 50.96 },
      today: new Date('2026-12-21T20:09:30Z'),
      page,
    })
    expect(revelstoke.azimuthDegrees).toBeGreaterThan(184)
    expect(revelstoke.elevationDegrees).toBeGreaterThan(noon.elevationDegrees + 2)
    const later = resolveLight(now, { place, today: new Date('2026-12-21T20:39:30Z'), page })
    expect(later.azimuthDegrees).toBeGreaterThan(noon.azimuthDegrees + 5)
    const midnight = resolveLight(now, { place, today: new Date('2026-12-21T08:00:00Z'), page })
    expect(midnight.elevationDegrees).toBeLessThan(-50)
    expect(midnight.sunColour).toEqual([0, 0, 0])
    expect(midnight.nightLight.strength).toBe(MOON_STRENGTH)
  })

  it('takes a date and a zone with the time, today and the place’s own without them', () => {
    const at = (sun: Partial<{ date: string | null; timeZone: string | null }>) =>
      resolveLight({ ...clear, sun: { kind: 'clock', time: '12:00', ...sun } }, { place, today, page })
    const summer = at({ date: '2026-06-21' })
    // Midsummer near noon at 54° N: 90 − 54 + 23.4 = 59.5° at its highest.
    expect(summer.elevationDegrees).toBeGreaterThan(50)
    expect(at({ date: null })).toEqual(at({}))
    expect(at({ timeZone: 'Mars/Olympus' })).toEqual(at({}))
    // The same clock time an hour east is an hour sooner.
    const edmonton = at({ date: '2026-06-21', timeZone: 'America/Edmonton' })
    expect(summer.moment.instant - edmonton.moment.instant).toBe(3_600_000)
  })

  it('says what now is at the place', () => {
    const nowAt = (where: typeof place, at: Date) => lightAt(sunFor({ kind: 'now' }, where, at))
    expect(nowAt(place, new Date('2026-12-21T20:09:30Z'))).toMatch(/^1[23]:09 there: the sun is 13° up in the south\.$/)
    expect(nowAt(place, new Date('2026-12-21T08:00:00Z'))).toMatch(/there: the sun is down\.$/)
    expect(nowAt(place, new Date('2026-12-21T16:05:00Z'))).toMatch(/twilight before sunrise\.$/)
    expect(nowAt(place, new Date('2026-12-21T16:34:00Z'))).toMatch(/on the horizon in the southeast\.$/)
    expect(nowAt(place, new Date('2026-12-22T00:10:00Z'))).toMatch(/twilight after sunset\.$/)
  })

  it('has no sunlight at dusk or night, and a dim blue sky at night', () => {
    const dusk = resolveLight({ ...clear, sun: { kind: 'stated', id: 'dusk' } }, { place, today, page })
    expect(dusk.elevationDegrees).toBe(STATED_SUNS.dusk.elevationDegrees)
    expect(Math.max(...dusk.sunColour)).toBeLessThan(0.3)
    const night = resolveLight({ ...clear, sun: { kind: 'stated', id: 'night' } }, { place, today, page })
    expect(night.sunColour).toEqual([0, 0, 0])
    expect(night.skyColour[2]).toBeGreaterThan(night.skyColour[0])
    expect(Math.max(...night.skyColour)).toBeLessThan(0.6)
  })

  it('warms a low sun, whitens a high one, and greys both under cloud', () => {
    const low = lightColours(6, 0)
    const high = lightColours(45, 0)
    expect(low.sunColour[2]).toBeLessThan(high.sunColour[2])
    const grey = lightColours(45, 1)
    expect(Math.abs(grey.sunColour[0] - grey.sunColour[2])).toBeLessThan(
      Math.abs(high.sunColour[0] - high.sunColour[2]),
    )
    // Cloud over the page's own light greys it too.
    const cloudy = resolveLight({ ...clear, weather: 'overcast' }, { place, today, page })
    expect(cloudy.cloudCover).toBe(1)
    expect(cloudy.sunColour[0] - cloudy.sunColour[2]).toBeLessThan(page.sunColour[0] - page.sunColour[2])
  })
})

describe('the engine’s environment for it', () => {
  it('puts the sun where the light says, with its colours and the snow on the trees', () => {
    const light = resolveLight(clear, { place, today, page })
    const environment = conditionsEnvironment(light, {
      place,
      renderer: 'smartimposter',
      ground: 'snow',
      canopySnow: 0.8,
    })
    expect(environment.sunPosition).toEqual({ elevationDegrees: 8, azimuthDegrees: 50 })
    expect(environment.sun).toBe('true')
    expect(environment.ground).toBe('snow')
    expect(environment.visibilityKm).toBe(12)
    expect(environment.canopySnow).toBe(0.8)
    expect(environment.exposure).toBe('auto')
    // A tint of the engine's own light: the brightest channel 1.
    expect(Math.max(...environment.sunColour!)).toBe(1)
    expect(environment.sunColour![2]).toBeLessThan(0.5)
    const half = conditionsEnvironment(light, {
      place,
      renderer: 'smartimposter',
      ground: 'snow',
      colourScale: 0.5,
    })
    expect(half.sunColour![2]).toBeGreaterThan(environment.sunColour![2])
    expect(half.canopySnow).toBeUndefined()
  })

  it('sends a still scene none of a live one’s fields', () => {
    const plain = lightEnvironment(resolveLight(still, { place, today, page }), place)
    for (const field of ['canopySnow', 'sunColour', 'skyColour', 'exposure', 'nightLight', 'stars'])
      expect(field in plain).toBe(false)
  })

  it('tells the engine the moment the light is of, not one hour for every light', () => {
    const environment = (sun: Conditions['sun'], at = today) =>
      conditionsEnvironment(resolveLight({ ...clear, sun }, { place, today: at, page }), {
        place,
        renderer: 'smartimposter',
      })
    // Now: the instant itself, whatever clock shows it.
    const now = environment({ kind: 'now' }, new Date('2026-12-16T20:09:30.250Z'))
    expect(now.utc).toBe('2026-12-16T20:09:30.000Z')
    expect(Date.parse(now.dateTime)).toBe(Date.parse(now.utc))
    // A time on the clock: that time, on its date.
    expect(environment({ kind: 'clock', time: '10:30', date: '2026-07-01' }).dateTime).toBe('2026-07-01T10:30:00-07:00')
    // A light that is a look: a moment of today whose sun stands at its height, on its side of the sky.
    for (const [sun, placed] of [
      [{ kind: 'page' }, page],
      [{ kind: 'stated', id: 'dusk' }, STATED_SUNS.dusk],
      [{ kind: 'stated', id: 'night' }, STATED_SUNS.night],
    ] as const) {
      const sent = environment(sun)
      expect(sent.sunPosition).toEqual({
        elevationDegrees: placed.elevationDegrees,
        azimuthDegrees: placed.azimuthDegrees,
      })
      const real = sunFor({ kind: 'now' }, place, new Date(sent.utc))
      expect(Math.abs(real.elevationDegrees - placed.elevationDegrees)).toBeLessThan(0.2)
    }
    const real = (sun: Conditions['sun']) => sunFor({ kind: 'now' }, place, new Date(environment(sun).utc))
    expect(real({ kind: 'page' }).azimuthDegrees).toBeLessThan(180)
    expect(real({ kind: 'stated', id: 'dusk' }).azimuthDegrees).toBeGreaterThan(180)
  })

  it('names the closest moment for a sun the day never has', () => {
    const real = (sun: { azimuthDegrees: number; elevationDegrees: number }, day: string) => {
      const at = momentOfSun(sun, place, new Date(day))
      return sunFor({ kind: 'now' }, place, new Date(at.instant))
    }
    // A June night at 54° N is never 30° under: solar midnight, the lowest it gets.
    expect(real(STATED_SUNS.night, '2026-06-21T20:00:00Z').elevationDegrees).toBeCloseTo(-12.6, 0)
    // A December sun is never 53° up: solar noon.
    const noon = real({ azimuthDegrees: 53, elevationDegrees: 53 }, '2026-12-21T20:00:00Z')
    expect(noon.elevationDegrees).toBeCloseTo(12.6, 1)
    expect(Math.abs(noon.azimuthDegrees - 180)).toBeLessThan(2)
  })

  it('reads a stored value back, anything strange as the default', () => {
    expect(parseConditions(null, clear)).toEqual(clear)
    expect(
      parseConditions(
        { sun: { kind: 'clock', time: '15:00' }, weather: 'snow', cloudCover: 3, visibilityKm: 'x' },
        clear,
      ),
    ).toEqual({
      sun: { kind: 'clock', time: '15:00' },
      weather: 'snow',
      cloudCover: 1,
      visibilityKm: 12,
    })
    expect(parseConditions({ sun: { kind: 'stated', id: 'noon' }, weather: 'hail' }, clear).sun).toEqual({
      kind: 'page',
    })
    // The date and zone a time was chosen with come back with it; a date that is not one does not.
    const dated: Conditions = {
      ...clear,
      sun: { kind: 'clock', time: '10:30', date: '2026-02-28', timeZone: 'America/Edmonton' },
      ground: 'snow',
    }
    expect(parseConditions(JSON.parse(JSON.stringify(dated)), clear)).toEqual(dated)
    for (const date of ['2026-02-30', '28 February', 20260228, null])
      expect(parseConditions({ ...dated, sun: { kind: 'clock', time: '10:30', date } }, clear).sun).toEqual({
        kind: 'clock',
        time: '10:30',
      })
    for (const sun of [
      { kind: 'page' },
      { kind: 'now' },
      { kind: 'clock', time: '09:00' },
      { kind: 'stated', id: 'night' },
    ] as const)
      expect(sunFromKey(sunKey(sun))).toEqual(sun)
    // Another time of day keeps the date; another kind of light has none.
    expect(sunChosen('clock:13:00', dated.sun)).toEqual({ ...dated.sun, time: '13:00' })
    expect(sunChosen('now', dated.sun)).toEqual({ kind: 'now' })
    expect(sunChosen('clock:13:00', { kind: 'now' })).toEqual({ kind: 'clock', time: '13:00' })
  })
})

describe('the moon', () => {
  it('stands opposite the sun and climbs as the sun sinks, the same moon every night', () => {
    expect(moonFor(STATED_SUNS.night)).toEqual({ azimuthDegrees: 180, elevationDegrees: 44, strength: MOON_STRENGTH })
    const dusk = moonFor(STATED_SUNS.dusk)
    expect(dusk.azimuthDegrees).toBe(55)
    expect(dusk.elevationDegrees).toBeCloseTo(11.6, 9)
    // While the sun is up it waits low and unseen.
    expect(moonFor({ azimuthDegrees: 200, elevationDegrees: 20 })).toEqual({
      azimuthDegrees: 20,
      elevationDegrees: 8,
      strength: MOON_STRENGTH,
    })
  })

  it('goes with every light, and to the engine undimmed (the engine dims it by the cloud)', () => {
    const night = resolveLight(
      { ...clear, weather: 'overcast', sun: { kind: 'stated', id: 'night' } },
      { place, today, page },
    )
    expect(night.nightLight).toEqual(moonFor(STATED_SUNS.night))
    expect(resolveLight(clear, { place, today, page }).nightLight).toEqual(moonFor(page))
    const environment = conditionsEnvironment(night, { place, renderer: 'smartimposter', ground: 'snow' })
    expect(environment.nightLight).toEqual(night.nightLight)
    expect(environment.cloudCover).toBe(1)
  })
})
