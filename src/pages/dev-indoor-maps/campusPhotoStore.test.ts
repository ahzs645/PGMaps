import { describe, expect, it } from 'vitest'

import { NO_PAIRS, withPair } from '@/lib/photoMatching/pointPairs'
import type { Camera } from './campusPhoto'
import { readSession, sessionOf } from './campusPhotoStore'
import { isAccepted, type Shot } from './campusShot'

const pose = {
  lng: 1,
  lat: 2,
  altitudeMeters: 3,
  bearing: 4,
  pitch: 0,
  roll: 0,
  width: 800,
  height: 600,
  focalPx: 700,
  hfov: 59.5,
} as Camera
const points = withPair(NO_PAIRS, { pixel: [10, 20], lng: 1, lat: 2, elevation: 5 })
const shot = (patch: Partial<Shot> = {}): Shot => ({ file: { name: 'a.jpg' } as File, ...patch })
/** As the browser's database hands it back: a copy, equal and not the same. */
const kept = (shots: Shot[]) => readSession(structuredClone(sessionOf('main', 'batch', shots)))

describe('campus photos kept in the browser', () => {
  it('reads back the cameras, points and what was accepted', () => {
    const eye = { lng: 1, lat: 2, elevation: 3 }
    const accepted = { pose, source: 'points' as const, at: '2026-01-02T03:04:05Z' }
    const session = kept([shot({ floor: '3', pose, source: 'points', points, eye, accepted }), shot()])!
    expect(session).toMatchObject({ venue: 'main', batch: 'batch' })
    expect(session.shots[0]).toEqual({ name: 'a.jpg', floor: '3', pose, source: 'points', points, eye, accepted })
    expect(session.shots[1]).toEqual({ name: 'a.jpg', points: undefined })
    // The accepted camera is still the one in use, so it is still accepted.
    expect(isAccepted({ ...shot(), ...session.shots[0] })).toBe(true)
  })

  it('does not call a camera accepted that moved after', () => {
    const accepted = { pose, at: '2026-01-02T03:04:05Z' }
    const [read] = kept([shot({ pose: { ...pose, bearing: 5 }, accepted })])!.shots
    expect(read.accepted?.pose.bearing).toBe(4)
    expect(isAccepted({ ...shot(), ...read })).toBe(false)
  })

  it('keeps the last camera of a photo that is still opening', () => {
    expect(kept([shot({ kept: pose })])!.shots[0].pose).toEqual(pose)
  })

  it('leaves out what does not read, and opens nothing from a damaged record', () => {
    const session = readSession({
      venue: '11',
      batch: 'b',
      shots: [
        { name: 7, pose: { ...pose, lat: 'x' }, source: 'points', eye: { lng: 1 }, points: 4, accepted: {} },
        null,
        { name: 'b.jpg', floor: '9', pose, source: 'elsewhere' },
      ],
    })!
    expect(session.shots[0]).toEqual({ name: '', points: undefined })
    expect(session.shots[1]).toEqual({ name: '', points: undefined })
    expect(session.shots[2]).toEqual({ name: 'b.jpg', pose, source: undefined, points: undefined })
    for (const damaged of [
      null,
      4,
      {},
      { venue: 'elsewhere', batch: 'b', shots: [{}] },
      { venue: 'main', shots: [{}] },
      { venue: 'main', batch: 'b', shots: [] },
    ])
      expect(readSession(damaged)).toBeNull()
  })
})
