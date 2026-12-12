import { readFileSync } from 'node:fs'
import type { SceneCamera } from '../../../../src/pages/dev-forestry/sceneCamera'
import { loadImage, createCanvas } from '@napi-rs/canvas'

/**
 * Heuristic for one autumn photo, with the renderer's east/north/up axes and fitted roll.
 * Read the local, upright image once. Only a coarse warmth estimate biases the grouping.
 * Exposed soil and shadows can resemble foliage, and projection alone cannot resolve
 * occlusion. Do not use these hints to infer measured stems, health or species.
 */
export async function autumnGuide(photo: string, camera: Omit<SceneCamera, 'rollDegrees'> & { rollDegrees?: number }) {
  if (!camera.projection || camera.projection.aspectRatio < 0.1 || camera.projection.aspectRatio > 10)
    throw Error('Supply a matched perspective camera for the autumn guide.')
  const image = await loadImage(readFileSync(photo))
  const w = 72,
    h = Math.round(w / camera.projection.aspectRatio)
  if (Math.abs(image.width / image.height - camera.projection.aspectRatio) > 0.002)
    throw Error('Use the same crop and orientation as the matched camera.')
  const ctx = createCanvas(w, h).getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h).data
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const warm = Array.from({ length: w * h }, (_, i) => {
    const k = i * 4,
      r = pixels[k],
      g = pixels[k + 1],
      b = pixels[k + 2]
    // Warm foliage is brighter and less blue than shaded evergreens in this October photo.
    return 0.72 * clamp((r - 0.45 * g - 0.55 * b + 13) / 23) + 0.28 * clamp((r + g - 60) / 98)
  })
  const rad = Math.PI / 180
  const [cx, cy, cz] = camera.position
  const yaw = camera.bearingDegrees * rad,
    pitch = camera.pitchDegrees * rad,
    roll = (camera.rollDegrees ?? 0) * rad
  const focal = (h * 0.5) / Math.tan(camera.verticalFovDegrees * rad * 0.5)
  return (x: number, y: number, z: number, height: number) => {
    const e = x - cx,
      n = y - cy,
      u = z + 0.78 * height - cz
    const forward = e * Math.sin(yaw) + n * Math.cos(yaw)
    const depth = forward * Math.cos(pitch) + u * Math.sin(pitch)
    if (depth <= 0) return 0
    const level = e * Math.cos(yaw) - n * Math.sin(yaw),
      vertical = u * Math.cos(pitch) - forward * Math.sin(pitch)
    const a = w / 2 - 0.5 + (focal / depth) * (Math.cos(roll) * level + Math.sin(roll) * vertical)
    const b = h / 2 - 0.5 - (focal / depth) * (Math.cos(roll) * vertical - Math.sin(roll) * level)
    if (a < 0 || b < 0 || a >= w - 1 || b >= h - 1) return 0
    const i = Math.floor(a),
      j = Math.floor(b),
      dx = a - i,
      dy = b - j,
      k = j * w + i
    const sample =
      (1 - dy) * ((1 - dx) * warm[k] + dx * warm[k + 1]) + dy * ((1 - dx) * warm[k + w] + dx * warm[k + w + 1])
    const weight = clamp(Math.min(a, b, w - 1 - a, h - 1 - b) / 2)
    return weight * (sample - 0.4)
  }
}
