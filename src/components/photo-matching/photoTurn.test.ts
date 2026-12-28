import { describe, expect, it } from 'vitest'

import type { PhotoPose } from '@/lib/photoMatching/photoPose'

import { draggedCamera, dragPreview, dragTurn } from './photoTurn'

const camera = {
  lng: 0,
  lat: 0,
  altitudeMeters: 0,
  bearing: 90,
  pitch: 0,
  roll: 0,
  width: 800,
  height: 600,
  focalPx: 700,
} as PhotoPose
const centre = { x: 400, y: 300 }

describe('dragging the picture', () => {
  it('turns the camera away from the drag, so the scene follows the pointer', () => {
    const right = draggedCamera(camera, centre, { x: 500, y: 300 })!
    expect(right.bearing).toBeCloseTo(90 - (Math.atan(100 / 700) * 180) / Math.PI, 1)
    expect(draggedCamera(camera, centre, { x: 400, y: 400 })!.pitch).toBeGreaterThan(5)
  })

  it('rolls about the middle, keeping the direction', () => {
    const rolled = draggedCamera(camera, { x: 500, y: 300 }, { x: 400, y: 400 }, { roll: true })!
    expect(Math.abs(rolled.roll)).toBeCloseTo(90, 5)
    expect(rolled.bearing).toBeCloseTo(90, 5)
  })

  it('slides a still picture as far as the pointer went', () => {
    expect(dragPreview(camera, centre, { x: 480, y: 270 })).toBe('translate(10%, -5%)')
    expect(dragPreview(camera, { x: 500, y: 300 }, { x: 400, y: 400 }, { roll: true })).toBe(
      `rotate(${dragTurn(camera, { x: 500, y: 300 }, { x: 400, y: 400 })}deg)`,
    )
  })
})
