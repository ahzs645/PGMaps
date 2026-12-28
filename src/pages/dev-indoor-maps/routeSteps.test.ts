import { expect, it } from 'vitest'
import { room, view } from './visitorNetwork.testing'
import trips from './visitorSteps.testing.json'

// Taken from the packaged visitor itself: between them, every kind of step it wrote for 1,500 trips.
it.each(trips)('says $from to $to ($mode) as the visitor does', async ({ from, to, mode, steps }) => {
  const trip = await view.directions(room(from).key, room(to).key, mode as 'walk' | 'nosteps', {} as never)
  expect(trip.steps.map((s) => [s.message, s.floor, (s.metres ?? 0).toFixed(1) + ' m'].join(' | '))).toEqual(steps)
})
