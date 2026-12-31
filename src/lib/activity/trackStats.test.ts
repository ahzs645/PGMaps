import { describe, expect, it } from 'vitest'
import { HIKE, HIKE_MOVING_S, noisyTrack } from './fixtures/noisyTrack'
import { activityStats, hysteresisClimb, resampleEven, runningMedian, samplesFromFixes } from './trackStats'
import { formatClock, formatPace, formatSpeed, formatTrackDistance, statsRows } from './format'

const hike = noisyTrack({ legs: HIKE, firstFixAfterS: 20, jumps: [700], badAltitudes: [[300, 312]] })
const span = [{ started: hike.start, ended: hike.end }]

describe('activityStats on a noisy hike', () => {
  const stats = activityStats(hike.samples, span, { activity: 'hike' })

  it('measures distance within a few percent, without the stop wander or the jump', () => {
    expect(stats.distanceM).toBeGreaterThan(7500 * 0.97)
    expect(stats.distanceM).toBeLessThan(7500 * 1.04)
    expect(stats.rejected).toBeGreaterThanOrEqual(1)
  })

  it('drops a jump as a spike even when the activity allows car speeds', () => {
    const unknown = activityStats(hike.samples, span)
    expect(unknown.activity).toBe('other')
    expect(unknown.rejected).toBeGreaterThanOrEqual(1)
    expect(unknown.maxSpeed!).toBeLessThan(2)
    expect(Math.abs(unknown.distanceM - stats.distanceM)).toBeLessThan(1)
  })

  it('separates moving time from the ten-minute stop and the wait for the first fix', () => {
    expect(stats.elapsedMs).toBe(hike.end - hike.start)
    expect(stats.movingMs / 1000).toBeGreaterThan(HIKE_MOVING_S * 0.93)
    expect(stats.movingMs / 1000).toBeLessThan(HIKE_MOVING_S * 1.05)
    const long = stats.pauses.filter((p) => p.end - p.start >= 8 * 60_000)
    expect(long).toHaveLength(1)
    // The stop begins after the 3 km climb at 1.1 m/s.
    expect((long[0].start - hike.start) / 1000).toBeCloseTo(3000 / 1.1, -2)
    expect(stats.paused).toBe(false)
  })

  it('counts climb and descent with the filter, far nearer the truth than raw GPS altitude', () => {
    expect(stats.elevation.source).toBe('gps')
    expect(stats.elevation.ascentM).toBeGreaterThan(300 * 0.85)
    expect(stats.elevation.ascentM).toBeLessThan(300 * 1.15)
    expect(stats.elevation.descentM).toBeGreaterThan(300 * 0.85)
    expect(stats.elevation.descentM).toBeLessThan(300 * 1.15)
    expect(stats.elevation.dropped).toBeGreaterThan(0)
    let raw = 0
    for (let i = 1; i < hike.samples.length; i++)
      raw += Math.max(0, hike.samples[i].altitude! - hike.samples[i - 1].altitude!)
    expect(raw - 300).toBeGreaterThan(3 * Math.abs(stats.elevation.ascentM - 300))
  })

  it('drops altitudes with a poor vertical accuracy', () => {
    const unfiltered = activityStats(hike.samples, span, { activity: 'hike', maxVerticalAccuracyM: Infinity })
    expect(unfiltered.elevation.dropped).toBe(0)
    expect(unfiltered.elevation.ascentM).toBeGreaterThan(stats.elevation.ascentM + 30)
  })

  it('speeds and pace come from moving time, the top speed from a window', () => {
    expect(stats.averageSpeed!).toBeCloseTo(7500 / HIKE_MOVING_S, 1)
    expect(stats.averagePace!).toBeCloseTo(1000 / stats.averageSpeed!, 6)
    expect(stats.maxSpeed!).toBeGreaterThan(1.3)
    expect(stats.maxSpeed!).toBeLessThan(2)
    expect(stats.currentSpeed).toBeNull()
  })

  it('splits by kilometre: slower uphill, moving time summing to about the whole', () => {
    expect(stats.splits.filter((s) => !s.partial).length).toBeGreaterThanOrEqual(7)
    const whole = stats.splits.filter((s) => !s.partial)
    expect(whole.every((s) => Math.abs(s.distanceM - 1000) < 1e-6)).toBe(true)
    expect(whole[0].pace!).toBeGreaterThan(whole[whole.length - 1].pace!)
    expect(whole[0].ascentM).toBeGreaterThan(50)
    const sum = stats.splits.reduce((n, s) => n + s.movingMs, 0)
    expect(Math.abs(sum - stats.movingMs) / stats.movingMs).toBeLessThan(0.02)
  })

  it('splits by mile in imperial units', () => {
    const miles = activityStats(hike.samples, span, { activity: 'hike', units: 'imperial' })
    expect(miles.splits[0].distanceM).toBeCloseTo(1609.344, 6)
    expect(miles.splits.length).toBe(5)
    expect(miles.splits.at(-1)!.partial).toBe(true)
  })

  it('classes the stretches into uphill, flat and downhill', () => {
    const g = stats.grades!
    expect(g.uphill.distanceM).toBeGreaterThan(2500)
    expect(g.downhill.distanceM).toBeGreaterThan(2500)
    expect(g.flat.distanceM).toBeGreaterThan(1000)
    expect(g.uphill.ascentM).toBeGreaterThan(240)
    expect(g.downhill.descentM).toBeGreaterThan(240)
  })

  it('draws equal-step series for the graphs', () => {
    expect(stats.series.elevation).toHaveLength(120)
    expect(Math.max(...stats.series.elevation)).toBeGreaterThan(960)
    expect(stats.series.speed).toHaveLength(120)
    // The stop shows as zero speed somewhere in the series.
    expect(Math.min(...stats.series.speed)).toBe(0)
  })

  it('uses DEM elevations when the caller supplies them', () => {
    const dem = activityStats(hike.samples, span, { activity: 'hike', demElevations: hike.dem })
    expect(dem.elevation.source).toBe('dem')
    expect(dem.elevation.noiseM).toBe(3)
    expect(dem.elevation.ascentM).toBeCloseTo(300, -1)
  })
})

describe('a recording still running', () => {
  const half = hike.samples.filter((s) => s.t <= hike.start + 2000 * 1000)
  const last = half[half.length - 1].t

  it('shows the current speed from a fresh fix, preferring the receiver speed', () => {
    const open = [{ started: hike.start, ended: null }]
    const live = activityStats(half, open, { activity: 'hike', now: last + 2000 })
    expect(live.paused).toBe(false)
    expect(live.currentSpeed!).toBeGreaterThan(0.8)
    expect(live.currentSpeed!).toBeLessThan(1.5)
    const doppler = half.map((s) => ({ ...s, speed: 1.12 }))
    expect(activityStats(doppler, open, { activity: 'hike', now: last + 2000 }).currentSpeed).toBe(1.12)
  })

  it('auto-pauses when the phone falls silent, and stops counting moving time', () => {
    const open = [{ started: hike.start, ended: null }]
    const before = activityStats(half, open, { activity: 'hike', now: last + 2000 })
    const silent = activityStats(half, open, { activity: 'hike', now: last + 120_000 })
    expect(silent.paused).toBe(true)
    expect(silent.currentSpeed).toBeNull()
    // Moving time ends at the last fix: the two seconds after it were moving only while a fix could still come.
    expect(before.movingMs - silent.movingMs).toBe(2000)
    expect(silent.elapsedMs - before.elapsedMs).toBe(118_000)
  })

  it('counts nothing across a pause the person made', () => {
    const cut = hike.start + 1000 * 1000
    const resume = hike.start + 1600 * 1000
    const legs = [
      { started: hike.start, ended: cut },
      { started: resume, ended: hike.end },
    ]
    const stats = activityStats(hike.samples, legs, { activity: 'hike' })
    expect(stats.elapsedMs).toBe(hike.end - hike.start - 600_000)
    const whole = activityStats(hike.samples, span, { activity: 'hike' })
    expect(stats.distanceM).toBeLessThan(whole.distanceM - 400)
  })
})

describe('helpers', () => {
  it('runningMedian removes one spike', () => {
    expect(runningMedian([1, 1, 50, 1, 1])).toEqual([1, 1, 1, 1, 1])
  })
  it('hysteresisClimb ignores wobble under the noise', () => {
    expect(hysteresisClimb([0, 4, -3, 5, 20, 16, 30], 5)).toMatchObject({ ascentM: 30, descentM: 0 })
  })
  it('resampleEven interpolates', () => {
    expect(resampleEven([0, 10], [0, 100], 3, 10)).toEqual([0, 50, 100])
  })
  it('samplesFromFixes reads a saved or imported track, and refuses one without times', () => {
    const points: [number, number][] = [
      [-122.75, 53.91],
      [-122.749, 53.91],
    ]
    expect(samplesFromFixes(points, [{ elevationM: 1 }, { elevationM: 2 }])).toBeNull()
    const read = samplesFromFixes(points, [
      { time: '2026-07-01T16:00:00Z', elevationM: 700 },
      { time: '2026-07-01T16:01:00Z', elevationM: 705 },
    ])!
    expect(read.spans).toEqual([{ started: read.samples[0].t, ended: read.samples[1].t }])
    expect(read.samples[1].altitude).toBe(705)
  })
  it('formats', () => {
    expect(formatClock(3_723_000)).toBe('1:02:03')
    expect(formatClock(65_000)).toBe('1:05')
    expect(formatTrackDistance(1234, 'metric')).toBe('1.23 km')
    expect(formatTrackDistance(1609.344, 'imperial')).toBe('1.00 mi')
    expect(formatSpeed(1, 'metric')).toBe('3.6 km/h')
    expect(formatPace(600, 'metric')).toBe('10:00 /km')
    expect(formatPace(null, 'metric')).toBe('–')
    const rows = statsRows(activityStats(hike.samples, span, { activity: 'hike' }), true)
    expect(rows[0][0]).toBe('Moving time')
    expect(rows.some(([label]) => label === 'Climb (GPS, filtered)')).toBe(true)
  })
})
