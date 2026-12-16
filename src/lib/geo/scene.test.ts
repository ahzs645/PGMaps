import { describe, it, expect } from 'vitest'
import { decodeCamera, localFrame, surfaceHeight } from './sceneCamera'
import { binaryGrid, eventAt, eventFrame, eventLabel } from './observationGrid'
import { terrainVertices } from './sceneLayers'
import { shrubGeometry } from '../forestry/sceneStand'

describe('local map scene primitives', () => {
  it('redraws only when a detection appears or leaves the two-day highlight', () => {
    const dates = new Uint16Array([0, 201, 204, 201])
    expect([199, 201, 202, 203, 204, 205, 206, 220].map((day) => eventFrame(dates, day))).toEqual([
      0, 201, 201, 203, 204, 204, 206, 206,
    ])
  })
  it('projects positions in metres and keeps shared camera coordinates bounded', () => {
    const frame = localFrame([-121, 40])
    const [east, north] = frame.offset(frame.point(163.4, -80.3).toArray())
    expect(east).toBeCloseTo(163.4, 5)
    expect(north).toBeCloseTo(-80.3, 5)
    expect(decodeCamera('-121,40,17.2,-70,54,-11')).toMatchObject({ center: [-121, 40], elevation: -11, roll: 0 })
    for (const input of ['0,40,13,0,0,NaN', '0,90,13,0,0,0', '0,,13,0,0,0', '0,40,13,0,180,0'])
      expect(decodeCamera(input)).toBeUndefined()
  })
  it('uses the same diagonal as the terrain triangles for ground clearance', () => {
    const values = [0, 2, 4, 10]
    expect(surfaceHeight(values, 2, 0.5, 0.5)).toBe(5)
    expect(surfaceHeight(values, 2, 0.75, 0.25)).toBe(3.5)
    expect(surfaceHeight(values, 2, 0.25, 0.75)).toBe(4.5)
    const make = (missing: boolean) =>
      terrainVertices(
        2,
        1,
        1,
        (i) => values[i],
        (k) => (missing && k === 3 ? null : [255, 255, 255]),
      )
    expect(make(false).length).toBe(36)
    expect(make(true).length).toBe(0)
    expect(shrubGeometry([[1, 2, 3, 1.5, 1]], 1)).toEqual(shrubGeometry([[1, 2, 3, 1.5, 1]], 1))
  })
  it('preserves unsigned dates, grid orientation and missing detections', () => {
    const grid = {
      bounds: [1, 2, 3, 4] as [number, number, number, number],
      width: 2,
      height: 2,
      days: binaryGrid(btoa(String.fromCharCode(14, 1, 0, 0, 202, 0, 0, 0)), 4, 'unsigned'),
      error: new Uint8Array([3, 0, 2, 0]),
    }
    expect(eventAt(grid, 1.1, 3.9)).toEqual({ day: 270, error: 3 })
    expect(eventAt(grid, 1.1, 2.1)?.day).toBe(202)
    expect(eventAt(grid, 2.8, 3.1)).toBeNull()
    expect(eventAt(grid, 3, 3)).toBeNull()
    expect(eventLabel(2021, 201)).toBe('20 Jul 2021')
    expect(() => binaryGrid('AAAA', 4, 'unsigned')).toThrow()
  })
})
