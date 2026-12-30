import { describe, expect, it } from 'vitest'

import { plainCredit, sheetMarks, sheetRows, type SheetFacts } from './checkSheet'
import { projectToPhoto, type PhotoPose } from './photoPose'

const camera = {
  lng: 0,
  lat: 0,
  altitudeMeters: 100,
  bearing: 0,
  pitch: 0,
  roll: 0,
  width: 800,
  height: 600,
  focalPx: 700,
  k1: 0,
  k2: 0,
  hfov: 59.5,
} as PhotoPose & { hfov: number }
const facts: SheetFacts = { camera, how: 'Set by hand', acceptedAt: null }
const text = (rows: ReturnType<typeof sheetRows>) => rows.map(({ label, value }) => `${label}: ${value}`).join('\n')

describe('the check sheet', () => {
  it('leaves the camera’s place out unless it is asked for', () => {
    const away = { ...facts, camera: { ...camera, lat: 12.345678 } }
    expect(text(sheetRows(away, { place: false }))).not.toContain('12.34')
    expect(text(sheetRows(away, { place: true }))).toContain('Place: 12.345678')
  })

  it('says what is not known yet', () => {
    const words = text(sheetRows(facts, { place: false }))
    expect(words).toContain('Not accepted yet')
    expect(words).toContain('Still open: No points were paired.')
  })

  it('can show pairs on a preview without implying a point fit', () => {
    const words = text(sheetRows({ ...facts, pairedCount: 2 }, { place: false }))
    expect(words).toContain('2 marked for comparison')
    expect(words).not.toContain('No points')
    expect(words).not.toContain('in the solve')
  })

  it('gives the held-out and check errors of a solve, and leaves no doubt row when none is left', () => {
    const solve = { rmsPx: 2.34, heldOutMetresMax: 0.61, pairs: Array(7) } as unknown as SheetFacts['solve']
    const rows = sheetRows(
      { ...facts, acceptedAt: '2026-01-02T03:04:05Z', solve, checks: { px: 3, meters: 0.4 } },
      { place: false },
    )
    const words = text(rows)
    expect(words).toContain('Camera: Accepted 2026-01-02')
    expect(words).toContain('7 in the solve, 2.3 px RMS, worst held out 0.6 m')
    expect(words).toContain('Worst check point: 3.0 px, 0.4 m')
    expect(words).not.toContain('Still open')
    expect(text(sheetRows({ ...facts, solve }, { place: false }))).toContain('No check point was kept')
  })

  it('numbers a point the same on both pictures, and leaves one out of view off the scene', () => {
    const north = { lng: 0, lat: 0.001, elevation: 100 }
    const pairs = [
      { id: 'a', pixel: [10, 20] as [number, number], ...north },
      { id: 'b', pixel: [30, 40] as [number, number], ...north, lat: -0.001 },
    ]
    const at = projectToPhoto(camera, north.lng, north.lat, north.elevation)!
    expect(
      sheetMarks(camera, pairs, [
        { id: 'a', n: 1, on: true },
        { id: 'b', n: 2, on: false },
      ]),
    ).toEqual([
      { n: 1, on: true, photo: { x: 10, y: 20 }, scene: { x: at.x, y: at.y } },
      { n: 2, on: false, photo: { x: 30, y: 40 }, scene: null },
    ])
  })
})

it('writes a linked map credit as words', () => {
  expect(plainCredit('Imagery © A. <a href="https://example.org/" rel="noreferrer">Terrain tiles</a> (B).')).toBe(
    'Imagery © A. Terrain tiles (B).',
  )
})
