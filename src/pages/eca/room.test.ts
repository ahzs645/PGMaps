import { expect, it } from 'vitest'
import { ha, plannedIn, projectClearing, type Basin } from './model'
import { compareSchedules, roomUnder } from './room'

const strip = (from: number, to: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [-122 + from / 1000, 53],
      [-122 + to / 1000, 53],
      [-122 + to / 1000, 53.01],
      [-122 + from / 1000, 53.01],
      [-122 + from / 1000, 53],
    ],
  ],
})
const whole = strip(0, 10)
const bare: Basin = { name: 'Bare', ha: ha(whole), geometry: whole, rows: [] }
const settings = { years: 40, fire: 100 }
const inclusive = { limit: 30, strict: false }

it('leaves the hectares between the clearing and the limit', () => {
  const scenario = { basin: bare, settings, proposal: bare.ha * 0.1, planned: [] }
  const room = roomUnder(scenario, 2026, inclusive)
  expect(room.ha / bare.ha).toBeCloseTo(0.2)
  expect(room).toMatchObject({ already: false })
  expect(room.fitsFrom).toBeUndefined()
})

it('holds room for a cut planned later, less what has recovered by then', () => {
  const planned = plannedIn(bare, [{ name: 'Later', year: 2046, geometry: strip(0, 2) }])
  const room = roomUnder({ basin: bare, settings, proposal: 0, planned }, 2026, inclusive)
  // 10% is free in 2046, when a cut made now has half recovered. It cannot pass 20%, nor 30% today.
  expect(room.ha / bare.ha).toBeCloseTo(0.2, 1)
})

it('gives the first year a clearing over the limit would fit', () => {
  const basin: Basin = {
    ...bare,
    rows: [{ year: 2026, kind: 'harvest', geometry: strip(0, 3), ha: ha(strip(0, 3)) }],
  }
  const scenario = { basin, settings, proposal: basin.ha * 0.15, planned: [] }
  const room = roomUnder(scenario, 2026, inclusive)
  expect(room.ha / basin.ha).toBeCloseTo(-0.15, 1)
  // The 30% cut today has to fall to 15%, which takes half its recovery.
  expect(room.fitsFrom).toBeGreaterThanOrEqual(2046)
  expect(room.fitsFrom).toBeLessThanOrEqual(2047)
  expect(roomUnder(scenario, room.fitsFrom!, inclusive).fitsFrom).toBeUndefined()
  expect(roomUnder({ ...scenario, proposal: basin.ha * 0.4 }, 2026, inclusive).fitsFrom).toBeNull()
})

it('says when the watershed is over before the clearing, and treats a strict limit as reached at the line', () => {
  const scenario = { basin: bare, settings, proposal: bare.ha * 0.25, planned: [] }
  expect(roomUnder(scenario, 2026, { limit: 25, strict: false }).fitsFrom).toBeUndefined()
  expect(roomUnder(scenario, 2026, { limit: 25, strict: true }).fitsFrom).toBeNull()
  const full = { ...bare, rows: [{ year: 2026, kind: 'fire', geometry: strip(0, 5), ha: ha(strip(0, 5)) }] }
  expect(roomUnder({ ...scenario, basin: full, proposal: 0 }, 2026, inclusive).already).toBe(true)
})

it('sets the plan’s schedules side by side over the same years, and agrees with the block’s own projection', () => {
  const [a, b] = [strip(0, 2), strip(4, 6)]
  const outlooks = compareSchedules(bare, settings, [
    {
      id: 'now',
      name: 'Now',
      cuts: [
        { name: 'A', year: 2026, geometry: a },
        { name: 'B', year: 2026, geometry: b },
      ],
    },
    {
      id: 'apart',
      name: 'Apart',
      cuts: [
        { name: 'A', year: 2026, geometry: a },
        { name: 'B', year: 2046, geometry: b },
        { name: 'Elsewhere', year: 2090, geometry: strip(100, 102) },
      ],
    },
  ])
  expect(outlooks[0].highest).toMatchObject({ year: 2026 })
  expect(outlooks[0].highest.percent).toBeCloseTo(40, 0)
  expect(outlooks[1]).toMatchObject({ cuts: 2, highest: { year: 2046 } })
  expect(outlooks[1].highest.percent).toBeCloseTo(30, 0)
  expect(outlooks.map((o) => o.years.length)).toEqual([41, 41])
  const own = projectClearing(
    bare,
    { ...settings, proposal: 0 },
    undefined,
    2046,
    plannedIn(bare, [
      { name: 'A', year: 2026, geometry: a },
      { name: 'B', year: 2046, geometry: b },
    ]),
  )
  expect(outlooks[1].years.at(-21)!.percent).toBeCloseTo(own.now.percent)
})
