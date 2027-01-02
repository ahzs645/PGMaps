import { describe, expect, it } from 'vitest'
import { objectsAtCut, streetModel, streetObj } from './model'
import { axonometricStyles, eyePosition, projectStreet, type AxonometricStyle } from './projection'
import { crossing, makeZone, presetProfile, presets } from './profile'

describe('projecting the design', () => {
  it('draws the subgrade before every street band from every corner, with the near facade cut away', () => {
    const profile = presetProfile()
    const pieces = streetModel(profile, true)
    for (const corner of [0, 1, 2, 3]) {
      const projection = projectStreet(pieces, profile, 'axonometric', corner, null)
      expect(projection.groups[0].layer).toBe('base')
      const ground = projection.groups.filter((g) => g.layer === 'ground')
      expect(ground).toHaveLength(profile.bands.length)
      expect(ground.every((g) => g.polygons.length)).toBe(true)
      expect(projection.groups.some((g) => g.layer === (corner === 0 || corner === 3 ? 'left' : 'right'))).toBe(false)
    }
  })

  it('uses the selected travel direction and only offers cameras for matching facilities', () => {
    const profile = presetProfile()
    expect(eyePosition(profile, 'driver', 4)?.direction).toBe(-1)
    expect(eyePosition(profile, 'driver', 6)?.direction).toBe(1)
    expect(eyePosition(profile, 'pedestrian', 3)?.x).toBeCloseTo(1.5)
    expect(eyePosition({ ...profile, bands: [makeZone('trees')] }, 'pedestrian', 0)).toBeNull()
  })

  it('keeps the ground plan to scale in military projection and gives all four styles distinct extents', () => {
    const profile = presetProfile()
    const pieces = streetModel(profile, true)
    const styles = Object.keys(axonometricStyles) as AxonometricStyle[]
    const views = styles.map((style) => projectStreet(pieces, profile, 'axonometric', 0, null, style))
    expect(new Set(views.map((v) => v.viewBox)).size).toBe(styles.length)
    const military = views[styles.indexOf('military')]
    const { polygons } = military.groups.find((group) => group.zone === 0 && group.layer === 'ground')!
    const surface = polygons[polygons.length - 1]
    const [a, b, c] = surface.points.split(' ').map((point) => point.split(',').map(Number))
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(profile.bands[0].width, 4)
    expect(Math.hypot(c[0] - b[0], c[1] - b[1])).toBeCloseTo(profile.length, 4)
  })

  it('keeps generated objects clear across the full crosswalk and reads object centres from the plan', () => {
    for (const key of Object.keys(presets)) {
      const profile = presetProfile('Road', key)
      const span = crossing(profile)
      if (!span) continue
      const model = streetModel(profile, true)
      for (const position of [span.start, span.center, span.end - 0.01])
        expect(objectsAtCut(model, position).size).toBe(0)
    }
    const profile = presetProfile()
    const model = streetModel(profile, true)
    expect(objectsAtCut(model, 3).get(0)).toBeCloseTo(0.96)
    expect(objectsAtCut(model, 3).get(7)).toBeCloseTo(17.75)
    const noPeople = streetModel(profile, false)
    expect(objectsAtCut(noPeople, 3).has(0)).toBe(false)
    profile.crosswalk = false
    expect(crossing(profile)).toBeNull()
    expect(objectsAtCut(streetModel(profile, true), 26).has(7)).toBe(true)
  })

  it('projects finite geometry for every included design', () => {
    for (const key of Object.keys(presets)) {
      const profile = presetProfile('Name', key)
      const pieces = streetModel(profile, true)
      for (const view of ['plan', 'perspective', 'axonometric'] as const) {
        const eye = eyePosition(profile, 'pedestrian', 0) ?? eyePosition(profile, 'driver', 0)
        if (view === 'perspective' && !eye) continue
        const scene = projectStreet(pieces, profile, view, 0, eye)
        expect(scene.viewBox.split(' ').map(Number).every(Number.isFinite)).toBe(true)
        expect(scene.groups.flatMap((g) => g.polygons).every(({ points }) => !/(Infinity|NaN)/.test(points))).toBe(true)
      }
    }
  })

  it('writes valid OBJ indices for the same geometry used in the viewer', () => {
    const profile = presetProfile()
    const pieces = streetModel(profile, false)
    const lines = streetObj(pieces).split('\n')
    const vertices = lines.filter((line) => line.startsWith('v '))
    const faces = lines.filter((line) => line.startsWith('f '))
    expect(faces).toHaveLength(pieces.reduce((n, p) => n + p.faces.length, 0))
    expect(vertices).toHaveLength(pieces.flatMap((p) => p.faces.flatMap((f) => f.points)).length)
    expect(Number(faces[faces.length - 1].split(' ').pop())).toBe(vertices.length)
  })
})
