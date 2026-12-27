import { describe, expect, it } from 'vitest'
import { appleTilt, readExif } from './exifPose'

/** An Apple maker note with only the acceleration vector in it. */
function note(x: number, y: number, z: number) {
  const bytes = new Uint8Array(14 + 2 + 12 + 24)
  bytes.set(new TextEncoder().encode('Apple iOS\0'))
  const view = new DataView(bytes.buffer)
  view.setUint16(12, 0x4d4d)
  view.setUint16(14, 1)
  view.setUint16(16, 0x0008)
  view.setUint16(18, 10)
  view.setUint32(20, 3)
  view.setUint32(24, 28)
  ;[x, y, z].forEach((value, i) => {
    view.setInt32(28 + 8 * i, Math.round(value * 1e5))
    view.setInt32(32 + 8 * i, 1e5)
  })
  return bytes
}
const tilt = (x: number, y: number, z: number) => appleTilt(note(x, y, z))!
const [s, c] = [Math.sin(Math.PI / 9), Math.cos(Math.PI / 9)]

describe('how a phone was held', () => {
  it('is level and unturned held upright, and sideways either way', () => {
    for (const [x, y] of [
      [0, -1],
      [1, 0],
      [-1, 0],
      [0, 1],
    ]) {
      expect(tilt(x, y, 0).roll).toBeCloseTo(0, 3)
      expect(tilt(x, y, 0).pitch).toBeCloseTo(0, 3)
    }
  })
  it('has its right side raised when gravity pulls to its left', () => {
    expect(tilt(-s, -c, 0).roll).toBeCloseTo(20, 2)
    expect(tilt(s, -c, 0).roll).toBeCloseTo(-20, 2)
    // The same turn on a phone held sideways.
    expect(tilt(c, -s, 0).roll).toBeCloseTo(20, 2)
  })
  it('keeps pitch and roll apart, and gives no roll pointed at the ground', () => {
    const both = tilt(-s * c, -c * c, -s)
    expect(both.roll).toBeCloseTo(20, 2)
    expect(both.pitch).toBeCloseTo(-20, 2)
    expect(tilt(0.05, 0.02, -1).roll).toBe(0)
  })
})

describe('the exact time', () => {
  const size = { width: 3, height: 4 }
  const at = (tags: Record<string, unknown>) => readExif(tags, size).takenExactly
  it('has seconds, their parts and the zone the camera wrote', () => {
    const DateTimeOriginal = '2026:07:01 09:05:07'
    expect(at({ DateTimeOriginal, SubSecTimeOriginal: '432', OffsetTimeOriginal: '-07:00' })).toBe(
      '2026-07-01T09:05:07.432-07:00',
    )
    expect(at({ DateTimeOriginal })).toBe('2026-07-01T09:05:07')
    // No zone, but a satellite's clock.
    expect(at({ DateTimeOriginal, GPSDateStamp: '2026:07:01', GPSTimeStamp: [16, 5, 6] })).toBe(
      '2026-07-01T16:05:06.000Z',
    )
    expect(at({})).toBeNull()
  })
})
