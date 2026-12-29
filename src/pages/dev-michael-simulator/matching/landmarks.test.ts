import { describe, expect, it } from 'vitest'
import { projectToPhoto, type PhotoPose } from '@/lib/photoMatching/photoPose'
import type { ControlPair } from '@/lib/photoMatching/controlPose'
import { NO_PAIRS } from '@/lib/photoMatching/pointPairs'
import { fitLandmarks, landmarkMarks } from './landmarks'
import { createTerrainHost } from './terrain'
import { height, width } from './terrainElevation'

// Synthetic controls for a known camera. No photographs or field locations.
const truth: PhotoPose = {
  lng: -117,
  lat: 37,
  altitudeMeters: 1500,
  bearing: 5,
  pitch: -2,
  roll: 2.5,
  width: 1280,
  height: 720,
  focalPx: 900,
  k1: 0,
  k2: 0,
}
const eye = { ...truth, bearing: 188, pitch: -22, roll: 0 }
const source = { elevationAt: () => 1300 }
const pairs: ControlPair[] = [
  [-0.006, 0.011, 1520],
  [0.003, 0.009, 1440],
  [0.007, 0.022, 1690],
  [-0.017, 0.03, 1660],
].map(([x, y, elevation], i) => {
  const lng = truth.lng + x,
    lat = truth.lat + y
  const p = projectToPhoto(truth, lng, lat, elevation)!
  return { id: 'p' + i, pixel: [p.x, p.y], lng, lat, elevation }
})

describe('Landmarks paired by the reviewer', () => {
  it('uses a single landmark to suggest direction without changing roll', () => {
    const start = { ...eye, roll: truth.roll }
    const fit = fitLandmarks(start, { pairs: [pairs[0]], off: [] }, true, source)
    expect(fit.ok).toBe(true)
    if (!fit.ok) return
    expect(fit.pose.bearing).toBeCloseTo(truth.bearing, 5)
    expect(fit.pose.pitch).toBeCloseTo(truth.pitch, 5)
    expect(fit.pose.roll).toBe(start.roll)
    expect(fit.mode).toBe('point')
    expect(fit.solve).toBeNull()
    expect(fit.cautions.length).toBeGreaterThan(0)
  })
  it('solves rotation, reserves a check and projects the map pins into the frame', () => {
    const points = { pairs, off: ['p2'] }
    const fit = fitLandmarks(eye, points, false, source)
    expect(fit.ok).toBe(true)
    if (!fit.ok) return
    expect(fit.pose.bearing).toBeCloseTo(truth.bearing, 5)
    expect(fit.pose.pitch).toBeCloseTo(truth.pitch, 5)
    expect(fit.pose.roll).toBeCloseTo(truth.roll, 5)
    expect(fit.pose.lng).toBe(truth.lng)
    expect(fit.pose.lat).toBe(truth.lat)
    expect(fit.pose.altitudeMeters).toBe(truth.altitudeMeters)
    expect(fit.solve?.pairs.map((x) => x.id)).toEqual(['p0', 'p1', 'p3'])
    expect(fit.mode).toBe('angles')
    const marks = landmarkMarks(fit.pose, points)
    expect(marks[2].on).toBe(false)
    expect(marks[2].n).toBe(3)
    expect(marks[2].solvedPixel?.x).toBeCloseTo(pairs[2].pixel[0])
    expect(marks[2].solvedPixel?.y).toBeCloseTo(pairs[2].pixel[1])
  })

  it('keeps frame map numbering across area pins and in missed check messages', () => {
    const bad = { ...pairs[2], pixel: [75, 50] as [number, number] }
    const mapped = {
      pairs: [pairs[0], pairs[1], bad],
      off: ['p2'],
      mapNumbers: new Map([
        ['p0', 2],
        ['p1', 4],
        ['p2', 5],
      ]),
    }
    expect(landmarkMarks(eye, mapped).map((row) => row.n)).toEqual([2, 4, 5])
    expect(fitLandmarks(eye, mapped, false, source)).toMatchObject({
      ok: false,
      reason: expect.stringContaining('Check point 5'),
    })
  })
  it('leaves poor matches unresolved, including an independent check that would miss', () => {
    const bad = { ...pairs[2], pixel: [75, 50] as [number, number] }
    expect(fitLandmarks(eye, { pairs: [...pairs.slice(0, 2), bad], off: ['p2'] }, false, source)).toMatchObject({
      ok: false,
      reason: expect.stringContaining('Check point 3'),
    })
    expect(fitLandmarks(eye, { pairs: [...pairs.slice(0, 2), bad], off: [] }, false, source)).toMatchObject({
      ok: false,
    })
    expect(fitLandmarks(eye, { pairs: [pairs[0], pairs[0]], off: [] }, false, source)).toMatchObject({ ok: false })
    expect(
      fitLandmarks(eye, { pairs: [{ ...pairs[0], lng: eye.lng, lat: eye.lat }], off: [] }, false, source),
    ).toMatchObject({ ok: false })
    expect(fitLandmarks(eye, NO_PAIRS, false, source)).toMatchObject({ ok: false })
  })
  it('only shifts the camera when opted in with at least three points', () => {
    const moved = { ...eye, lng: eye.lng + 0.00008 }
    const fit = fitLandmarks(moved, { pairs, off: [] }, true, source)
    expect(fit.ok).toBe(true)
    if (!fit.ok) return
    expect(fit.mode).toBe('position')
    expect(Math.abs(fit.pose.lng - truth.lng)).toBeLessThan(0.00008)
    expect(fit.pose.altitudeMeters).toEqual(eye.altitudeMeters)
    expect(fit.pose.focalPx).toBeCloseTo(eye.focalPx)
    const two = fitLandmarks(moved, { pairs: pairs.slice(0, 2), off: [] }, true, source)
    expect(two).toMatchObject({ ok: true, mode: 'angles' })
  })
  it('uses the terrain worker for preview and leaves the input camera unchanged', async () => {
    const host = createTerrainHost()
    await host({ kind: 'grid', data: new Uint8ClampedArray(width * height).fill(72) })
    const message = await host({ kind: 'landmarks', pose: eye, id: 8, points: { pairs, off: [] }, refine: false })
    expect(message).toMatchObject({ kind: 'landmarks', id: 8, fit: { ok: true }, candidate: { width: 240 } })
    expect(eye.bearing).toEqual(188)
  })
})
