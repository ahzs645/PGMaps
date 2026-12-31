import { expect, it } from 'vitest'
import { validCapture } from '@/lib/fieldNotes/alignment'
import { captureFrom } from './cameraCapture'
const landscape = { width: 1600, height: 900 }
it('reads true heading, signed coordinates and the displayed vertical lens angle', () => {
  const tags = {
    GPSLatitude: [1, 30, 0],
    GPSLatitudeRef: 'N',
    GPSLongitude: [2, 15, 0],
    GPSLongitudeRef: 'W',
    GPSAltitude: 155,
    GPSImgDirection: 90,
    GPSImgDirectionRef: 'T',
    FocalLengthIn35mmFormat: 26,
    Model: 'Private camera',
  }
  const c = captureFrom(tags, landscape)!
  expect(c).toEqual({ point: [-2.25, 1.5], altitude: 155, heading: 90, fov: expect.any(Number) })
  expect(captureFrom(tags, { width: 900, height: 1600 })!.fov).toBeGreaterThan(c.fov!)
})
it('ignores missing fixes, unreferenced or magnetic headings and unsupported metadata', () => {
  expect(
    captureFrom({ latitude: 0, longitude: 0, GPSAltitude: 60, GPSImgDirection: 1, GPSImgDirectionRef: 'M' }, landscape),
  ).toBeUndefined()
  expect(captureFrom({ GPSImgDirection: 30 }, landscape)).toBeUndefined()
  expect(captureFrom(null, landscape)).toBeUndefined()
  expect(validCapture({ altitude: 15 })).toBe(false)
  expect(validCapture({ fov: 181 })).toBe(false)
  expect(validCapture({ point: [1, -89] })).toBe(false)
  expect(validCapture({ ...{ model: 'unknown' }, heading: 90 })).toBe(false)
})
