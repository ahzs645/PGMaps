import { describe, expect, it } from 'vitest'
import { CROSSINGS_GROUP } from './crossingContextFixture'
import { nearestRecordedCrossing, parseCrossingsGroup, recordedCrossingText } from './fishPassageCrossings'

describe('the crossings snapshot', () => {
  it('matches the nearest recorded crossing on the same stream, within 50 m', () => {
    const g = parseCrossingsGroup(CROSSINGS_GROUP)
    const c = nearestRecordedCrossing(g, 356002369, [-123.12625, 53.95182])!
    expect(c).toMatchObject({ id: '1009903811', type: 'OBS', openBecause: ['MANUAL FIX'], barrier: 'PASSABLE' })
    expect(c.distanceM).toBeLessThan(5)
    expect(recordedCrossingText(c)).toBe(
      'Modelled road, resource/other crossing 1009903811, 3 m away: open-bottom, retyped by hand by bcfishpass’s maintainers; passable to fish.',
    )
    // Another stream's crossing a few metres off is not this stream's.
    expect(nearestRecordedCrossing(g, 356002785, [-123.12625, 53.95182])).toBeNull()
    const pscis = nearestRecordedCrossing(g, 356002369, [-123.12, 53.9518])!
    expect(recordedCrossingText(pscis)).toBe(
      'PSCIS crossing 6274 (assessed), 0 m away: closed-bottom (round); a barrier to fish.',
    )
  })

  it('refuses a file that is not a crossings snapshot', () => {
    expect(() => parseCrossingsGroup({ fields: [], rows: [] })).toThrow()
    expect(() => parseCrossingsGroup({ ...CROSSINGS_GROUP, rows: [[1, 2]] })).toThrow('does not match')
    expect(() => parseCrossingsGroup({ ...CROSSINGS_GROUP, codes: { barrier_status: [1] } })).toThrow('not text')
  })
})
