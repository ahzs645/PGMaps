import { describe, expect, it } from 'vitest'
import { fitCampus, original } from '../alignment'
import { venueFrame, venues } from '../mapFloors'
import type { XY } from '../walking'
import { metresOn, metresText, positionText } from './positions'

describe('positions', () => {
  it('go to a floor’s own metres and back in every building', () => {
    for (const venue of venues) {
      const frame = venueFrame(venue, fitCampus(original))
      for (const [x, z] of [
        [0, 0],
        [-28.01, 17.98],
        [120, -171.3],
      ] as XY[]) {
        const [a, b] = metresOn(frame, frame.at(x, z))
        expect(a).toBeCloseTo(x, 3)
        expect(b).toBeCloseTo(z, 3)
      }
    }
  })
  it('are written with latitude first', () => {
    expect(positionText([-122.8138682, 53.8912345])).toBe('53.891235, -122.813868')
    expect(metresText({ storey: '1', metres: [-28.013, 2] })).toBe('-28.01, 2.00')
  })
})
