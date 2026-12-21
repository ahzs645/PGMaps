import { expect, it } from 'vitest'
import { waterDateTicks } from './Charts'
it('distinguishes dates within a month and hours within a single day in UTC', () => {
  const first = Date.UTC(2026, 0, 1),
    hour = 3600000
  for (const [end, step] of [
    [24, 4],
    [24 * 21, 24],
    [24 * 365, 24 * 40],
  ]) {
    const tick = waterDateTicks(first, first + hour * end)
    expect(tick(first)).not.toBe(tick(first + hour * step))
  }
})
