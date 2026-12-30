import { expect, it } from 'vitest'
import { cameraFromEye } from '../campusPhoto'
import { spot } from '../campusShot'
import type { LibraryPhoto } from './library'
import { trustOf } from './matchLibrary'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762.5, bearing: 90, pitch: 2, roll: -7, hfov: 56.4 }
const known: Pick<LibraryPhoto, 'camera' | 'how' | 'check'> = { camera, how: 'Placed by hand', check: 'checked' }
const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
/** The camera as the match page opens it. */
const opened = (view: typeof camera) => cameraFromEye({ width: 1200, height: 1600, exif: NO_TAGS }, spot(view), view)

it('keeps what is known of a camera that was opened and left as it was', () => {
  expect(trustOf(known, { pose: opened(camera), source: 'saved' })).toEqual({ how: 'Placed by hand', check: 'checked' })
})

it('does not call another camera from a file checked', () => {
  const other = opened({ ...camera, bearing: 120 })
  expect(trustOf(known, { pose: other, source: 'saved' })).toEqual({ how: 'From a camera file', check: 'rough' })
})

it('believes the person who accepts a camera', () => {
  const pose = opened({ ...camera, bearing: 120 })
  expect(trustOf(known, { pose, source: 'edges', accepted: { pose, at: '2026-12-28T00:00:00.000Z' } }).check).toBe(
    'checked',
  )
  expect(trustOf(known, { pose, source: 'edges' }).check).toBe('rough')
})
