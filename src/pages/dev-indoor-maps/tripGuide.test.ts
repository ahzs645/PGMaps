import { describe, expect, it } from 'vitest'
import { mercator } from './mercator'
import { floorStepZoom, guideColumn, headingOf, stepCamera } from './stepCamera'
import { instructionRow } from './guideStep'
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

  it('gives both clients one list with a clear direction of travel and no duplicate floor labels', () => {
    expect(instructionRow(guide[1])).toEqual({ title: 'Take the lift up to Floor 2', detail: 'Floor 1 to Floor 2' })
    expect(instructionRow(guide[3])).toEqual({ title: 'Exit Conference Centre', detail: '11 m · 06-201 · Floor 2' })
    expect(instructionRow(guide[4])).toEqual({ title: 'Follow Trail 10', detail: '157 m · Outdoors' })
    const [stairs, ramp] = tripGuide([
      { message: 'Take the stairs down to Floor 1', floor: '2' },
      { message: 'Take the west ramp down on Floor 1', floor: '1' },
    ])
    expect(instructionRow(stairs).detail).toBe('Floor 2 to Floor 1')
    expect(instructionRow(ramp)).toEqual({ title: 'Take the west ramp down on Floor 1', detail: '' })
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

  it('keeps a landing centred in the uncovered part of a short phone at every bearing', () => {
    expect(guideColumn(390, 844)).toBe(0)
    expect(guideColumn(320, 480)).toBe(0)
    expect(guideColumn(768, 1024)).toBe(0)
    const point = [-122.814, 53.892] as const
    for (const width of [568, 640, 740]) {
      const left = guideColumn(width, 320)
      expect(left).toBe(288)
      const view = { width, height: 320, top: 12, bottom: 56, side: 40, left }
      for (const bearing of [0, 45, 90, 180, 270]) {
        const { center, zoom } = stepCamera([point], view, { min: 16, max: 20 }, bearing)
        const pixels = 512 * 2 ** zoom
        const [x, y] = mercator([...point]).map((v, i) => (v - mercator(center)[i]) * pixels)
        const angle = (bearing * Math.PI) / 180
        const screenX = width / 2 + Math.cos(angle) * x + Math.sin(angle) * y
        const screenY = view.height / 2 - Math.sin(angle) * x + Math.cos(angle) * y
        expect(screenX).toBeCloseTo((width + left) / 2)
        expect(screenY).toBeCloseTo((view.height + view.top - view.bottom) / 2)
      }
    }
  })

  it('compensates for a raised landing at map scale, including on a tilted landscape phone', () => {
    // A 90° vertical field of view places the camera 160 pixels from a 320 px screen.
    expect(floorStepZoom(20, 160, 320, 0, 90)).toBeCloseTo(19)
    expect(floorStepZoom(20, 80, 320, 60, 90)).toBeCloseTo(19)
    expect(floorStepZoom(20, 0, 320, 38, 36)).toBe(20)
    expect(floorStepZoom(20, -40, 320, 38, 36)).toBe(20)
    expect(floorStepZoom(20, 160, 0, 38, 36)).toBe(20)
    expect(floorStepZoom(20, 160, 844, 38, 36)).toBeGreaterThan(floorStepZoom(20, 160, 320, 38, 36))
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
