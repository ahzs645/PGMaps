import { describe, expect, it } from 'vitest'
import { headingOf, stepCamera } from './stepCamera'
import { tripGuide } from './tripGuide'

const guide = tripGuide([
  { message: 'Start on the hallway pathway near 07-240', floor: '1', metres: 5 },
  { message: 'Take the lift up 4.4 m to Floor 2.', floor: '1', metres: 0 },
  { message: 'Turn left', floor: '2', metres: 30 },
  {
    message: 'Exit Conference Centre via 06-201 · Floor 2 · 11.4 m',
    metres: 11.4,
    crossing: { direction: 'Exit', room: '06-201', floor: '2', building: 'Conference Centre' },
  },
  { message: 'Follow Trail 10 · 156.6 m', metres: 156.6 },
  {
    message: 'Check in at reception · 14-206 · 17.1 m',
    metres: 17.1,
    facility: { level: '14-2', points: [] },
  },
  { message: 'Continue to Squash court · 14-268 · 40.0 m', metres: 40, facility: { level: '14-2', points: [] } },
])

describe('the trip guide', () => {
  it('says what each step asks, with its distance apart from the words', () => {
    expect(guide.map((s) => [s.move, s.title, s.distance])).toEqual([
      ['start', 'Start near 07-240', '5 m'],
      ['lift', 'Take the lift up to Floor 2', undefined],
      ['left', 'Turn left', '30 m'],
      ['exit', 'Exit Conference Centre at 06-201', '11 m'],
      ['path', 'Follow Trail 10', '157 m'],
      ['desk', 'Check in at reception · 14-206', '17 m'],
      ['arrive', 'Continue to Squash court · 14-268', '40 m'],
    ])
  })

  it('asks for 3D only where a floor changes, and says where that leads', () => {
    expect(guide.map((s) => s.to)).toEqual([undefined, '2', undefined, undefined, undefined, undefined, undefined])
    expect(guide.filter((s) => s.landmark).map((s) => s.move)).toEqual(['lift', 'exit', 'desk'])
    expect([guide[0].place, guide[0].floor, guide[4].place, guide[4].floor]).toEqual([
      'Main building',
      'Floor 1',
      'Campus outdoors',
      undefined,
    ])
  })

  it('counts down and moves along the line, with no two steps in one place', () => {
    expect(guide[0].left.metres).toBeCloseTo(260.1)
    expect(guide.at(-1)!.left.metres).toBeCloseTo(40)
    expect([guide[0].at, guide.at(-1)!.at]).toEqual([0, 1])
    guide.slice(1).forEach((s, i) => expect(s.at).toBeGreaterThan(guide[i].at))
  })

  it('reads the visitor’s other ways of saying a step', () => {
    const said = [
      'Start outside 08-155 and head straight',
      'Bear right into 08-100',
      'Turn around',
      'Take stairs down to Floor 1',
      'Continue into building 10',
      'Arrive on the hallway pathway near 10-1060',
    ]
    expect(tripGuide(said.map((message) => ({ message, floor: '1' }))).map((s) => [s.move, s.title])).toEqual([
      ['start', 'Start outside 08-155 and head straight'],
      ['bear-right', 'Bear right into 08-100'],
      ['around', 'Turn around'],
      ['stairs', 'Take stairs down to Floor 1'],
      ['straight', 'Continue into building 10'],
      ['arrive', 'Arrive at 10-1060'],
    ])
  })

  it('turns the way ahead up the screen', () => {
    expect(
      headingOf([
        [-122.8, 53.9],
        [-122.8, 53.91],
      ]),
    ).toBeCloseTo(0)
    expect(
      headingOf([
        [-122.8, 53.9],
        [-122.79, 53.9],
      ]),
    ).toBeCloseTo(90)
    expect(
      headingOf([
        [-122.79, 53.9],
        [-122.8, 53.9],
      ]),
    ).toBeCloseTo(270)
    expect(
      headingOf([
        [-122.8, 53.9],
        [-122.8, 53.9],
      ]),
    ).toBeUndefined()
  })

  it('holds a step between the cards, upright and close', () => {
    const view = { width: 400, height: 800, top: 200, bottom: 100, side: 40 }
    const east = [
      [-122.814, 53.892],
      [-122.812, 53.892],
    ]
    const camera = stepCamera(east, view, { min: 16, max: 20 })
    expect(camera.bearing).toBeCloseTo(90)
    // East is up, so covering more of the top than the foot looks further east than the middle.
    expect(camera.center[0]).toBeGreaterThan(-122.813)
    expect(camera.center[1]).toBeCloseTo(53.892, 5)
    const length = ((0.002 / 360) * 512 * 2 ** camera.zoom) / 500
    expect(length).toBeCloseTo(0.68, 2)
    // A lift has nowhere to point: the map stays as it was turned, no closer than allowed.
    expect(stepCamera([east[0]], view, { min: 16, max: 20 }, 33)).toMatchObject({ bearing: 33, zoom: 20 })
  })
})
