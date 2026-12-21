import { describe, expect, it } from 'vitest'
import { magneticDeclination } from '@pgmaps/geo-toolkit/calculations/geomagnetism'
import {
  bearingLabel,
  coneHalfAngle,
  declinationLabel,
  headingDelta,
  nextFollowMode,
  createHeadingTracker,
  HEADING_SMOOTHING_MS,
  shouldSendHeading,
  smoothHeading,
  type HeadingSent,
  trueHeadingOf,
} from '../src/location/compass'
import { headingConePixels, hexColour } from '../src/location/headingCone'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

const PRINCE_GEORGE = { lat: 53.9171, lon: -122.7497 }
const DATE = new Date(Date.UTC(2026, 11, 18))

describe('headingDelta', () => {
  it('turns the short way round north', () => {
    expect(headingDelta(350, 10)).toBe(20)
    expect(headingDelta(10, 350)).toBe(-20)
    expect(headingDelta(0, 180)).toBe(180)
    expect(headingDelta(90, 90)).toBe(0)
    expect(headingDelta(720 + 5, -5)).toBe(-10)
  })
})

describe('smoothHeading', () => {
  it('takes the first reading as it is', () => {
    expect(smoothHeading(null, 123, 0)).toBe(123)
    expect(smoothHeading(null, -10, 0)).toBe(350)
  })

  it('averages across north, never through south', () => {
    const halfway = smoothHeading(358, 4, HEADING_SMOOTHING_MS * Math.LN2)
    // Half a time constant's weight (e^(−ln 2) = ½): 358 + 6/2 = 1.
    expect(halfway).toBeCloseTo(1, 9)
    const back = smoothHeading(2, 356, HEADING_SMOOTHING_MS * Math.LN2)
    expect(back).toBeCloseTo(359, 9)
    for (let i = 0, h: number | null = null; i < 50; i++) {
      h = smoothHeading(h, i % 2 ? 359 : 1, 30)
      expect(h < 5 || h > 355).toBe(true)
    }
  })

  it('settles on a steady heading and ignores no elapsed time', () => {
    let h = 10
    for (let i = 0; i < 40; i++) h = smoothHeading(h, 200, 100)
    expect(h).toBeCloseTo(200, 3)
    expect(smoothHeading(10, 200, 0)).toBe(10)
  })
})

describe('shouldSendHeading', () => {
  it('sends the first heading, then at most every 100 ms and only for a turn of a degree', () => {
    expect(shouldSendHeading(null, 10, 3, 0)).toBe(true)
    const last = { heading: 10, accuracy: 3, at: 1000 }
    expect(shouldSendHeading(last, 30, 3, 1050)).toBe(false)
    expect(shouldSendHeading(last, 10.6, 3, 1200)).toBe(false)
    expect(shouldSendHeading(last, 11, 3, 1100)).toBe(true)
    expect(shouldSendHeading({ ...last, heading: 359.5 }, 0.5, 3, 1200)).toBe(true)
  })

  it('sends a change of accuracy without a turn', () => {
    const last = { heading: 10, accuracy: 3, at: 0 }
    expect(shouldSendHeading(last, 10, 1, 500)).toBe(true)
    expect(shouldSendHeading(last, 10, 1, 50)).toBe(false)
  })
})

describe('trueHeadingOf', () => {
  it("uses the platform's true heading when it has one", () => {
    expect(trueHeadingOf({ trueHeading: 47.5, magHeading: 30, accuracy: 3 }, null, DATE)).toEqual({
      heading: 47.5,
      source: 'true',
    })
  })

  it('adds the WMM2025 declination to the magnetic heading when the true one is −1', () => {
    const declination = magneticDeclination(PRINCE_GEORGE.lat, PRINCE_GEORGE.lon, DATE)
    // Prince George is about 15° to 16° east (NRCan, 2025).
    expect(declination).toBeGreaterThan(14)
    expect(declination).toBeLessThan(17)
    const result = trueHeadingOf({ trueHeading: -1, magHeading: 350, accuracy: 2 }, PRINCE_GEORGE, DATE)
    expect(result?.source).toBe('magnetic+declination')
    expect(result?.heading).toBeCloseTo((350 + declination) % 360, 9)
    expect(result!.heading).toBeLessThan(10)
  })

  it('has no heading without a true one and without a place', () => {
    expect(trueHeadingOf({ trueHeading: -1, magHeading: 120, accuracy: 3 }, null, DATE)).toBeNull()
    expect(trueHeadingOf({ trueHeading: -1, magHeading: Number.NaN, accuracy: 3 }, PRINCE_GEORGE, DATE)).toBeNull()
  })
})

describe('bearing labels', () => {
  it('writes a true bearing in the chosen reference with the local declination', () => {
    const declination = magneticDeclination(PRINCE_GEORGE.lat, PRINCE_GEORGE.lon, DATE)
    expect(bearingLabel(47, 'true', PRINCE_GEORGE, DATE)).toBe('047° T')
    const magnetic = Math.round((47 - declination + 360) % 360)
    expect(bearingLabel(47, 'magnetic', PRINCE_GEORGE, DATE)).toBe(`${String(magnetic).padStart(3, '0')}° M`)
  })

  it('falls back to true north, saying so, without a place for the declination', () => {
    expect(bearingLabel(47, 'magnetic', null, DATE)).toBe('047° T')
  })

  it('writes the declination east or west', () => {
    expect(declinationLabel(PRINCE_GEORGE, DATE)).toMatch(/^1[4-6]\.\d° E$/)
    // Western Europe has a small declination either side of zero; St John's, Newfoundland is west.
    expect(declinationLabel({ lat: 47.56, lon: -52.71 }, DATE)).toMatch(/° W$/)
  })

  it('reads epoch milliseconds as an instant, as the app passes Date.now()', () => {
    // Found on the simulator: Date.now() read as a decimal year gave "53.1° W" for Prince George.
    expect(declinationLabel(PRINCE_GEORGE, DATE.getTime())).toBe(declinationLabel(PRINCE_GEORGE, DATE))
    const fromMs = trueHeadingOf({ trueHeading: -1, magHeading: 350, accuracy: 2 }, PRINCE_GEORGE, DATE.getTime())
    expect(fromMs).toEqual(trueHeadingOf({ trueHeading: -1, magHeading: 350, accuracy: 2 }, PRINCE_GEORGE, DATE))
  })
})

describe('follow modes and the cone', () => {
  it('cycles off, position, heading and back', () => {
    expect(nextFollowMode('off', true)).toBe('position')
    expect(nextFollowMode('position', true)).toBe('heading')
    expect(nextFollowMode('heading', true)).toBe('off')
    expect(nextFollowMode('position', false)).toBe('off')
  })

  it('opens the cone as the compass is less sure', () => {
    expect([3, 2, 1, 0, null].map(coneHalfAngle)).toEqual([20, 32, 45, 60, 60])
  })

  it('draws the beam up from the centre, nothing behind it', () => {
    const radius = 30
    const data = headingConePixels(radius, 30, hexColour('#1f5fbf'))
    const alpha = (x: number, y: number) => data[(y * radius * 2 + x) * 4 + 3]
    expect(alpha(radius, radius - 10)).toBeGreaterThan(0)
    expect(alpha(radius, radius + 10)).toBe(0)
    expect(alpha(radius + 15, radius - 2)).toBe(0)
    // Fades outwards.
    expect(alpha(radius, radius - 5)).toBeGreaterThan(alpha(radius, radius - 25))
    expect([
      ...data.slice((radius - 10) * radius * 2 * 4 + radius * 4, (radius - 10) * radius * 2 * 4 + radius * 4 + 3),
    ]).toEqual([0x1f, 0x5f, 0xbf])
  })
})

describe('kept bearing reference', () => {
  it('keeps magnetic or true and drops anything else', () => {
    const kept = parseAppState(serializeAppState({ ...EMPTY_STATE, bearingReference: 'magnetic' }))
    expect(kept.bearingReference).toBe('magnetic')
    const junk = parseAppState(JSON.stringify({ ...EMPTY_STATE, bearingReference: 'grid' }))
    expect(junk.bearingReference).toBeUndefined()
    expect(parseAppState(serializeAppState(EMPTY_STATE)).bearingReference).toBeUndefined()
  })
})

/**
 * Runs a tracker the way the hook does: readings at their times, and `tick` whenever the tracker asks to be woken,
 * on a simulated clock. Returns every heading sent, in order.
 */
function simulate(readings: { at: number; heading: number; accuracy?: number }[], until: number) {
  const tracker = createHeadingTracker()
  const sent: HeadingSent[] = []
  let wake: number | null = null
  const take = (step: { send: HeadingSent | null; wakeIn: number | null }, now: number) => {
    if (step.send) sent.push(step.send)
    wake = step.wakeIn === null ? null : now + step.wakeIn
  }
  let next = 0
  for (let now = 0; now <= until; now++) {
    // A timer that fires at the same moment as a reading is replaced by the reading, as clearTimeout does.
    if (next < readings.length && readings[next].at === now) {
      const r = readings[next++]
      take(tracker.read(r.heading, r.accuracy ?? 3, now), now)
    } else if (wake !== null && now >= wake) take(tracker.tick(now), now)
  }
  return { sent, idle: wake === null }
}

describe('createHeadingTracker', () => {
  // Android: a reading every 50 ms while the heading turns 2° between them (40°/s), across north.
  const turn = Array.from({ length: 21 }, (_, i) => ({ at: i * 50, heading: (350 + 2 * i) % 360 }))

  it('settles exactly on the last reading after a turn and a stop, with no further readings', () => {
    const { sent, idle } = simulate(turn, 2000)
    expect(sent.at(-1)!.heading).toBe(30)
    // Within half a degree well under half a second after the last reading (1000 ms).
    const close = sent.find((s) => s.at > 1000 && Math.abs(((s.heading - 30 + 540) % 360) - 180) <= 0.5)
    expect(close!.at).toBeLessThan(1400)
    expect(idle).toBe(true)
  })

  it('keeps up with a steady turn and sends at most ten headings a second', () => {
    const { sent } = simulate(turn, 1000)
    for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(100)
    // Rate × τ = 40°/s × 0.08 s = 3.2°, plus a little for the 2° steps: 3.5° behind the reading at the moment.
    const last = sent.filter((s) => s.at <= 1000).at(-1)!
    const truth = (350 + (2 * last.at) / 50) % 360
    expect(Math.abs(((last.heading - truth + 540) % 360) - 180)).toBeLessThan(4)
    // Never through south.
    for (const s of sent) expect(s.heading < 40 || s.heading > 340).toBe(true)
  })

  it('sends a heading the throttle held back once its window ends', () => {
    // iOS: a quick 3° flick in two 1° steps inside one throttle window, then nothing.
    const { sent } = simulate(
      [
        { at: 0, heading: 100 },
        { at: 20, heading: 101 },
        { at: 40, heading: 102 },
        { at: 60, heading: 103 },
      ],
      1000,
    )
    expect(sent[0]).toEqual({ heading: 100, accuracy: 3, at: 0 })
    expect(sent.at(-1)!.heading).toBe(103)
    expect(sent.every((s, i) => i === 0 || s.at - sent[i - 1].at >= 100)).toBe(true)
  })

  it('sends a change of accuracy that comes with no turn', () => {
    const { sent } = simulate(
      [
        { at: 0, heading: 45, accuracy: 1 },
        { at: 30, heading: 45, accuracy: 3 },
      ],
      500,
    )
    expect(sent.map((s) => [s.heading, s.accuracy, s.at])).toEqual([
      [45, 1, 0],
      [45, 3, 100],
    ])
  })

  it('does nothing before a reading', () => {
    expect(createHeadingTracker().tick(0)).toEqual({ send: null, wakeIn: null })
  })
})
