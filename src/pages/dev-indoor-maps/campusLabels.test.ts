import { expect, it } from 'vitest'
import {
  buildingLabel,
  clearBoxes,
  labelSpot,
  labelSpots,
  nameSides,
  onScreen,
  placeNumbers,
  spreadNumbers,
  type Point,
} from './campusLabels'

const stop = { x: 200, y: 200 }
const touching = (a: Point, b: Point) => Math.abs(a.x - b.x) < 27 && Math.abs(a.y - b.y) < 24
// The campus on a phone, 03 to 10.
const phone = [
  [217, 402],
  [162, 320],
  [212, 327],
  [164, 387],
  [187, 350],
  [179, 291],
  [212, 292],
  [187, 257],
].map(([x, y]) => ({ x, y }))
const at = (scale: number) => phone.map(({ x, y }) => ({ x: x * scale, y: y * scale }))

it('leaves numbers alone when they have room', () => {
  expect(spreadNumbers(at(2))).toEqual(at(2))
})

it('moves touching numbers apart by a few pixels and keeps them all', () => {
  for (const scale of [1, 0.85]) {
    const homes = at(scale)
    const spots = spreadNumbers(homes)
    spots.forEach((spot, i) => {
      expect(spot).toBeDefined()
      expect(Math.abs(spot!.x - homes[i].x)).toBeLessThanOrEqual(14)
      expect(Math.abs(spot!.y - homes[i].y)).toBeLessThanOrEqual(14)
    })
  }
})

it('never leaves one number over another, however far out', () => {
  for (let scale = 1; scale > 0.05; scale -= 0.05) {
    const spots = spreadNumbers(at(scale)).filter((s) => s !== undefined)
    expect(spots.length).toBeGreaterThan(0)
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(touching(a, b)).toBe(false)))
  }
})

it('keeps the shelter label off the building numbers', () => {
  expect(labelSpot(stop, [])).toBe(labelSpots[0])
  // Numbers up to the left and up to the right send it under its stop.
  expect(
    labelSpot(stop, [
      { x: 168, y: 171 },
      { x: 217, y: 185 },
    ]),
  ).toBe(labelSpots[1])
  expect(labelSpot(stop, [stop])).toBeUndefined()
})

it('stays where it is until it really has to move', () => {
  const near = [{ x: 200 + 15 + 14.5 + 2, y: 186 }]
  expect(labelSpot(stop, near, labelSpots[0])).toBe(labelSpots[0])
  expect(labelSpot(stop, near, labelSpots[1])).toBe(labelSpots[1])
})

it('places the campus from the camera alone, as PGMaps Field needs', () => {
  const [a, b] = [
    [-122.8135, 53.892],
    [-122.8135, 53.893],
  ] as const
  const from = (camera: Parameters<typeof onScreen>[0]) => {
    const [p, q] = [onScreen(camera)(a), onScreen(camera)(b)]
    return [q.x - p.x, q.y - p.y]
  }
  // 111 m north at zoom 17 (0.352 m a pixel here) is up the screen, or to its right facing west.
  const [x, y] = from({ zoom: 17, bearing: 0, pitch: 0 })
  expect(x).toBeCloseTo(0)
  expect(y).toBeCloseTo(-316, -1)
  expect(from({ zoom: 17, bearing: -90, pitch: 0 })[0]).toBeCloseTo(-y)
  expect(from({ zoom: 17, bearing: 0, pitch: 60 })[1]).toBeCloseTo(y / 2)
})

it('puts building names where they cover nothing', () => {
  const at = (x: number, y: number, name = 'Weller Library') => ({ at: { x, y }, name })
  expect(nameSides([at(200, 100)], { width: 800 })).toEqual(['right'])
  // Another number stands on the right, and the edge of the map on the left.
  expect(nameSides([at(200, 100), at(260, 100, '')], { width: 800 })).toEqual(['left', undefined])
  expect(nameSides([at(20, 100), at(80, 100, '')], { width: 800 })).toEqual([undefined, undefined])
  expect(nameSides([{ ...at(20, 100), always: true }, at(80, 100, '')], { width: 800 })).toEqual(['right', undefined])
  // Two names do not cover each other, and one wanted goes first.
  expect(nameSides([at(200, 100), at(230, 118)], { width: 800 })).toEqual(['left', 'right'])
  expect(nameSides([at(700, 100)], { width: 800 })).toEqual(['left'])
  expect(nameSides([at(200, 100)], { width: 800, stops: [{ x: 250, y: 105 }] })).toEqual(['left'])
})

it('keeps a name on its side until it no longer fits', () => {
  const pair = (gap: number) => [{ at: { x: 200, y: 100 }, name: 'Agora' }, { at: { x: 200 + gap, y: 100 } }]
  // 80 px leaves the name just its own room: enough to stay on the right, not to move there.
  const fits = 80.5
  expect(nameSides(pair(fits), { width: 800, shown: ['right'] })[0]).toBe('right')
  expect(nameSides(pair(fits), { width: 800 })[0]).toBe('left')
  expect(nameSides(pair(60), { width: 800, shown: ['right'] })[0]).toBe('left')
})

it('keeps building names clear of the name under a mark outdoors', () => {
  const lab = { at: { x: 400, y: 122 }, name: 'Research Laboratory' }
  const plant = { x: 340, y: 100 }
  expect(nameSides([lab], { width: 520, stops: [{ ...plant, under: 'Power Plant' }] })).toEqual([undefined])
  expect(nameSides([lab], { width: 800, stops: [{ ...plant, under: 'Power Plant' }] })).toEqual(['right'])
})

it('leaves out what would cover something that matters more', () => {
  const box = (x: number, y: number, width = 24) => ({ x, y, width, height: 24 })
  expect(clearBoxes([box(0, 0), box(20, 10), box(24, 0), box(40, 0, 60)])).toEqual([true, false, true, false])
  // One that is left out takes no room from the next.
  expect(clearBoxes([box(0, 0), box(20, 0), box(30, 0)])).toEqual([true, false, true])
})

it.each([undefined, { x: 36, y: 28 }])('keeps the library note clear of tap targets at size %j', (size) => {
  const notes = new Map([['05', 'No matching times']])
  const building = (id: string, x: number) => ({ id, at: { x, y: 100 } })
  const near = [building('05', 24), building('07', 90), building('10', 255)]
  const [library, covered, clear] = placeNumbers(near, { notes, size, width: 350 })
  expect(library?.side).toBe('right')
  expect(covered).toBeNull()
  expect(clear).toBeTruthy()
  expect(buildingLabel('05', notes.get('05'))).toBe('Enter building 05 No matching times Weller Library')
  // The number comes back both at a closer zoom and on leaving the study layer.
  expect(placeNumbers([near[0], building('07', 225)], { notes, size, width: 350 })[1]).toBeTruthy()
  expect(placeNumbers(near, { size, width: 350 })[1]).toBeTruthy()
  expect(buildingLabel('14', undefined, 'Explore Building 14')).toBe('Explore Building 14 Northern Sport Centre')
})
