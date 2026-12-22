import { describe, expect, it } from 'vitest'
import {
  arcIsDashed,
  changeMoment,
  clockIsNominal,
  clockLabel,
  dayEvents,
  dayLabels,
  discView,
  FIRST_YEAR,
  jumpTo,
  LAST_YEAR,
  momentAt,
  momentJulianDay,
  offsetLabel,
  shownArcs,
  skyAt,
  starsUp,
  sunClock,
  type SkyMoment,
} from './skyState'

const STONEHENGE = { latitude: 51.1789, longitude: -1.8262 }
const PRINCE_GEORGE = { latitude: 53.917, longitude: -122.75 }
const PACIFIC = { offsetMinutes: -420, label: 'PDT' }

describe('moments', () => {
  it('goes to a Julian day and back on any clock', () => {
    const clock = sunClock(PRINCE_GEORGE.longitude)
    expect(clock.offsetMinutes).toBeCloseTo(-491)
    // Late evening here is already the next day in Universal Time.
    const moment = { year: -2499, dayOfYear: 365, minutes: 1430 }
    const back = momentAt(momentJulianDay(moment, clock), clock)
    expect(back).toMatchObject({ year: -2499, dayOfYear: 365 })
    expect(back.minutes).toBeCloseTo(1430, 2)
  })

  it('keeps changes on the calendar', () => {
    const leap: SkyMoment = { year: 2024, dayOfYear: 366, minutes: 600 }
    expect(changeMoment(leap, { year: 2023 })).toEqual({ year: 2023, dayOfYear: 365, minutes: 600 })
    expect(changeMoment(leap, { year: -9000 }).year).toBe(FIRST_YEAR)
    expect(changeMoment(leap, { year: 9000 }).year).toBe(LAST_YEAR)
  })

  it('labels the day in both calendars only while there were two', () => {
    expect(dayLabels({ year: -2499, dayOfYear: 172, minutes: 0 })).toEqual({ modern: '21 Jun', julian: '11 Jul' })
    expect(dayLabels({ year: 2026, dayOfYear: 172, minutes: 0 })).toEqual({ modern: '21 Jun', julian: null })
  })

  it('writes clock times and offsets', () => {
    expect(clockLabel(252.4)).toBe('04:12')
    expect(clockLabel(1439.9)).toBe('23:59')
    expect(offsetLabel(-491)).toBe('UT −8:11')
    expect(offsetLabel(-0.2)).toBe('UT +0:00')
    expect(clockIsNominal(-2499)).toBe(true)
    expect(clockIsNominal(2026)).toBe(false)
  })
})

describe('the sky at a moment', () => {
  it('has the Sun high at its own noon and no stars, and stars at midnight', () => {
    const noon = skyAt({ year: 2026, dayOfYear: 80, minutes: 727 }, STONEHENGE)
    expect(noon.sun.bearing).toBeGreaterThan(178)
    expect(noon.sun.bearing).toBeLessThan(182)
    expect(noon.darkness).toBe(0)
    const midnight = skyAt({ year: 2026, dayOfYear: 80, minutes: 7 }, STONEHENGE)
    expect(midnight.darkness).toBe(1)
    const stars = starsUp(midnight, 3)
    expect(stars.length).toBeGreaterThan(50)
    expect(stars.every(({ altitude }) => altitude > -2)).toBe(true)
    // Polaris stands at the latitude, due north.
    const polaris = stars.find(({ star }) => star.name === 'Polaris')
    expect(polaris?.altitude).toBeCloseTo(51.2, 0)
  })

  it('tells how much of a disc clears the skyline', () => {
    const place = { bearing: 90, apparentAltitude: 2, semidiameter: 0.26 }
    expect(discView(place)).toBe('clear')
    expect(discView(place, () => 2.1)).toBe('part')
    expect(discView(place, () => 3)).toBe('hidden')
  })
})

describe('arcs', () => {
  it('shows only what is switched on, seconds dashed', () => {
    expect(
      shownArcs(2026, { sunArcs: true, moonArcs: false })
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['december-solstice', 'equinox', 'june-solstice'])
    expect(shownArcs(2026, { sunArcs: false, moonArcs: true })).toHaveLength(4)
    expect(shownArcs(2026, { sunArcs: false, moonArcs: false })).toHaveLength(0)
    expect([arcIsDashed('equinox'), arcIsDashed('minor-north'), arcIsDashed('major-north')]).toEqual([
      true,
      true,
      false,
    ])
  })
})

describe('the day against a skyline', () => {
  it('matches the almanac at Prince George on the 2026 June solstice', () => {
    const sky = skyAt({ year: 2026, dayOfYear: 172, minutes: 0 }, PRINCE_GEORGE, PACIFIC)
    const { events, missing } = dayEvents(sky)
    const sunrise = events.find(({ id }) => id === 'sunrise')!
    // JPL Horizons: 11:39 UT at 45.94°.
    expect(Math.abs(sunrise.moment.minutes - (4 * 60 + 39))).toBeLessThan(1.5)
    expect(sunrise.contact.bearing).toBeCloseTo(45.94, 0)
    expect(events.map(({ contact }) => contact.julianDay)).toEqual(
      events.map(({ contact }) => contact.julianDay).sort((a, b) => a - b),
    )
    expect(events.length + missing.length).toBe(4)
  })

  it('says when the Sun does not rise or set', () => {
    const { missing } = dayEvents(skyAt({ year: 2026, dayOfYear: 172, minutes: 0 }, { latitude: 75, longitude: 0 }))
    expect(missing).toContain('The Sun stays above the skyline all day.')
  })

  it('jumps to sunrise on the solstice, on the skyline', () => {
    const skyline = () => 0.6
    const start = skyAt({ year: -2499, dayOfYear: 1, minutes: 0 }, STONEHENGE)
    const moment = jumpTo('june-solstice', start, skyline)
    const { sun } = skyAt(moment, STONEHENGE)
    // First gleam: the disc's upper edge on the ground line, at LiDAR Lens' 49.4°.
    expect(sun.apparentAltitude + sun.semidiameter).toBeCloseTo(0.6, 1)
    expect(sun.bearing).toBeCloseTo(49.4, 1)
    expect(sun.declination).toBeCloseTo(23.97, 1)
  })

  it('jumps to the Moon at its furthest north', () => {
    const start = skyAt({ year: 2026, dayOfYear: 1, minutes: 0 }, STONEHENGE)
    const major = jumpTo('major-standstill', start)
    expect(major.year).toBe(2025)
    // Topocentric: parallax lowers a rising Moon by up to a degree.
    expect(skyAt(major, STONEHENGE).moon.declination).toBeGreaterThan(27.5)
    expect(discView(skyAt(major, STONEHENGE).moon)).not.toBe('clear')
    const minor = jumpTo('minor-standstill', start)
    expect(Math.abs(minor.year - 2025)).toBeGreaterThan(7)
  })

  it('keeps the time where the Sun never rises', () => {
    const start = skyAt({ year: 2026, dayOfYear: 1, minutes: 600 }, { latitude: 80, longitude: 0 })
    expect(jumpTo('december-solstice', start)).toMatchObject({ year: 2026, minutes: 600 })
  })
})
