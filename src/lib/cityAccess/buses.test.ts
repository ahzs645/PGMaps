import { expect, it } from 'vitest'
import { tripsThen } from './buses'

it('works out trips from boardings a day and a trip', () => {
  expect(tripsThen({ daily: 620, perTrip: 26.8 })).toBe(23)
})
