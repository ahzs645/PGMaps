import { describe, expect, it } from 'vitest'
import { MUNTER_RATES, profileTravelTime } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { HIKE, HIKE_MOVING_S, noisyTrack, type Leg } from './fixtures/noisyTrack'
import { activityStats } from './trackStats'
import {
  acceptProposal,
  munterUnits,
  personalRateOptions,
  proposeMunterRates,
  readPersonalRates,
  STANDARD_MUNTER_RATES,
  type CalibrationTrip,
} from './munterProfiles'
import type { RecordingActivity } from './activities'

function trip(seed: number, legs: Leg[], activity: RecordingActivity = 'hike', key = 'trip-' + seed): CalibrationTrip {
  const t = noisyTrack({ seed, legs })
  return { key, activity, stats: activityStats(t.samples, [{ started: t.start, ended: t.end }], { activity }) }
}

describe('personal Munter rates', () => {
  it('uses the toolkit standard rates', () => {
    expect(STANDARD_MUNTER_RATES).toBe(MUNTER_RATES)
  })

  it('recovers the pace a person really walked from noisy tracks', () => {
    const trips = [1, 2, 3].map((seed) => trip(seed, HIKE))
    const [hike] = proposeMunterRates(trips)
    // Truth: 7.5 km, 300 m up, 300 m down in the moving time.
    const truth = munterUnits(7500, 300, 300) / (HIKE_MOVING_S / 3600)
    expect(hike.activity).toBe('hike')
    expect(hike.trips).toBe(3)
    expect(hike.standardRate).toBe(4)
    expect(Math.abs(hike.rate - truth) / truth).toBeLessThan(0.08)
    expect(hike.confidence).toBe('medium')
    expect(hike.spread!).toBeLessThan(0.1)
    // Uphill and downhill classes have enough time and elevation; flat has too little.
    expect(hike.uphill!.rate).toBeGreaterThan(0)
    expect(hike.downhill!.rate).toBeGreaterThan(0)
  })

  it('reaches high confidence with four agreeing trips, low with one', () => {
    expect(proposeMunterRates([1, 2, 3, 4].map((s) => trip(s, HIKE)))[0].confidence).toBe('high')
    expect(proposeMunterRates([trip(1, HIKE)])[0].confidence).toBe('low')
  })

  it('refuses trips that are too short or have no elevation', () => {
    const short = trip(5, [{ kind: 'walk', metres: 900, speed: 1.2, climb: 40 }])
    expect(proposeMunterRates([short])).toEqual([])
    const flat = trip(6, HIKE)
    expect(proposeMunterRates([{ ...flat, stats: { ...flat.stats, grades: null } }])).toEqual([])
    expect(proposeMunterRates([trip(7, HIKE, 'bike')])).toEqual([])
  })

  it('a ski tour feeds the touring rate going up and the descent rate going down', () => {
    const tour: Leg[] = [
      { kind: 'walk', metres: 4000, speed: 0.8, climb: 700 },
      { kind: 'walk', metres: 3000, speed: 6, climb: -700 },
    ]
    const proposals = proposeMunterRates([trip(8, tour, 'ski-tour'), trip(9, tour, 'ski-tour')])
    const up = proposals.find((p) => p.activity === 'ski-tour')!
    const down = proposals.find((p) => p.activity === 'ski-descent')
    // Truth going up: 4 km and 700 m of climbing (11 units) in 5,000 s.
    const truth = munterUnits(4000, 700, 0) / (4000 / 0.8 / 3600)
    expect(Math.abs(up.rate - truth) / truth).toBeLessThan(0.08)
    // The descent takes under half an hour, so it gives no rate of its own.
    expect(down).toBeUndefined()
  })

  it('counts legs of one recording as one trip', () => {
    const half = trip(10, HIKE.slice(0, 1), 'hike', 'same')
    const rest = trip(11, HIKE.slice(2), 'hike', 'same')
    expect(proposeMunterRates([half, rest])[0].trips).toBe(1)
  })

  it('applies only accepted rates, as profileTravelTime takes them', () => {
    const [proposal] = proposeMunterRates([1, 2, 3].map((s) => trip(s, HIKE)))
    expect(personalRateOptions(undefined)).toEqual({})
    const accepted = acceptProposal(proposal, '2026-12-19T12:00:00.000Z')
    const options = personalRateOptions({ hike: accepted })
    expect(options).toEqual({ hike: accepted.rate })
    const profile = [
      { distanceMeters: 0, elevationMeters: 700 },
      { distanceMeters: 3000, elevationMeters: 1000 },
    ]
    const standard = profileTravelTime(profile, 'hike')
    const personal = profileTravelTime(profile, 'hike', { rate: options })
    expect(personal.hours).toBeCloseTo((standard.hours * 4) / accepted.rate, 6)
  })

  it('reads stored rates strictly', () => {
    const good = { rate: 6.2, trips: 3, confidence: 'medium', acceptedAt: '2026-12-19T12:00:00.000Z', uphill: 7 }
    expect(readPersonalRates({ hike: good, snowshoe: { ...good, rate: 400 }, bike: good })).toEqual({ hike: good })
    expect(readPersonalRates({ hike: { ...good, confidence: 'sure' } })).toBeUndefined()
    expect(readPersonalRates([good])).toBeUndefined()
  })
})
