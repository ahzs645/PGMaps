import { describe, expect, it } from 'vitest'
import {
  withCameraFix,
  atEye,
  eyeAt,
  toGround,
  groundFromPixel,
  initialAlignment,
  pixelFromGround,
  gridKey,
} from './alignment'
import { openSession, inProject, readProject, writeProject, withResource, newAssets, mergeForms } from './project'
import { fieldLink, readFieldLink } from './links'
import { mark, transformMark, validInk, album, photos, asMark } from './markup'
import type { FieldNote } from './notebook'
import { readPhotoSheet } from './photoSheet'
import type { Scene } from './scene'
function plain(): Scene {
  return {
    origin: { lng: 0, lat: 0 },
    camera: { position: [0, 0, 10], bearingDegrees: 0, pitchDegrees: -20, verticalFovDegrees: 50 },
    terrain: { west: -50, south: -50, spacing: 1, columns: 101, rows: 101, heights: Array(10201).fill(0) },
    openings: [],
  }
}
describe('Offline terrain picks', () => {
  it('fills only missing camera fixes from a fresh, accurate observation', () => {
    const fix = { lon: 1, lat: 2, at: 500, accuracyM: 5 }
    const metadata = { fov: 50 }
    expect(withCameraFix(metadata, fix, 2000)).toEqual({ point: [1, 2], fixAccuracyM: 5, fov: 50 })
    expect(withCameraFix(metadata, fix, 22000)).toBe(metadata)
    expect(withCameraFix(undefined, { ...fix, accuracyM: 150 }, 2000)).toBeUndefined()
    expect(withCameraFix(undefined, { ...fix, accuracyM: null }, 2000)).toBeUndefined()
    expect(withCameraFix({ point: [3, 4] }, fix, 2000)).toEqual({ point: [3, 4] })
  })
  it('places a camera on known ground, keeps height above ground and treats air altitude as opt-in', () => {
    const s = plain()
    const point = toGround(s, 12, 18)
    s.terrain.heights.fill(15, 67 * 101, 70 * 101)
    const eye = eyeAt(s, point)!
    expect(eye[0]).toBeCloseTo(12)
    expect(eye[1]).toBeCloseTo(18)
    expect(eye[2]).toBeCloseTo(25)
    expect(atEye(s, eye).camera.position).toEqual(eye)
    expect(s.camera.position).toEqual([0, 0, 10])
    expect(eyeAt(s, point, 8)).toBeUndefined()
    expect(eyeAt(s, point, 200)?.[2]).toBe(200)
    expect(eyeAt(s, [1, 1])).toBeUndefined()
    const old = initialAlignment(s, true)
    expect(initialAlignment(s, true, { ...old, eye: [1, 1, -10] })).toEqual(old)
  })
  it('links the photo and plan in both directions with roll and a non-square frame', () => {
    const s = plain(),
      view = { ...initialAlignment(s, true), roll: 14, bearing: 33 }
    const point = groundFromPixel(s, view, 1.6, [0.63, 0.64])!
    const pixel = pixelFromGround(s, view, 1.6, point)!
    expect(pixel[0]).toBeCloseTo(0.63, 4)
    expect(pixel[1]).toBeCloseTo(0.64, 4)
    expect(groundFromPixel(s, view, 1.6, [0.5, 0])).toBeUndefined()
  })
  it.each([-0.08, 0.08])('keeps map and photo picks inverse with radial correction %s', (radial) => {
    const s = plain(),
      view = { ...initialAlignment(s, true), pitch: -54, roll: 7, radial }
    for (const ratio of [0.7, 1.6]) {
      const hit = groundFromPixel(s, view, ratio, [0.92, 0.82])!
      const pixel = pixelFromGround(s, view, ratio, hit)!
      expect(pixel[0]).toBeCloseTo(0.92, 5)
      expect(pixel[1]).toBeCloseTo(0.82, 5)
      expect(initialAlignment(s, true, { ...view, radial: 0.1 }).radial).toBeUndefined()
    }
  })
  it('stops at a ridge and rejects hidden and unknown ground', () => {
    const s = plain(),
      view = initialAlignment(s, true)
    s.terrain.heights.fill(12, 60 * 101, 61 * 101)
    expect(groundFromPixel(s, view, 1, [0.5, 0.5])![1]).toBeLessThan(11)
    expect(pixelFromGround(s, view, 1, [0, 30])).toBeUndefined()
    s.terrain.heights.fill(null, 60 * 101, 61 * 101)
    expect(groundFromPixel(s, view, 1, [0.5, 0.5])).toBeUndefined()
    expect(pixelFromGround(s, view, 1, [0, 30])).toBeUndefined()
  })
})
const scene = plain(),
  alignment = {
    ...initialAlignment(scene, true),
    eye: [10, 15, 12] as [number, number, number],
    roll: -9,
    radial: -0.035,
    opacity: 35,
    bearing: 140,
    openings: false,
  }
const image = 'data:image/jpeg;base64,/9j/AAAAAAAABBBB/9k='
const ink = [
  mark('Arrow', '#345678', '', [
    [0.2, 0.2],
    [0.3, 0.6],
  ]),
]
const n: FieldNote = {
  kind: 'point',
  id: 'one',
  points: [[0, 0]],
  note: 'Inspection',
  at: '2026-01-01T00:00:00.000Z',
  image,
  capture: { point: [0.0001, 0.0001], fov: 42, altitude: 15 },
  alignment,
  ink,
  morePhotos: [{ image, capture: { fov: 21 }, alignment: { ...alignment, bearing: 34 } }],
}
const form = {
  id: 'survey_example',
  version: 1,
  title: 'Survey',
  fields: [{ id: 'site', label: 'Site', type: 'text' as const }],
}
const sheet = readPhotoSheet({
  format: 'pgmaps-photo-layers',
  version: 1,
  width: 200,
  height: 150,
  image,
  layers: [
    {
      label: 'Road',
      color: '#334455',
      width: 2,
      runs: [
        [
          [0, 10, 500],
          [60, 10, 1500],
        ],
      ],
    },
  ],
  edits: { hidden: [0], styles: [], ink },
})
const camera = { lng: 0, lat: 0, z: 13 }
const project = { ...withResource(withResource(newAssets(), scene), sheet), forms: [form], notes: [n], camera }
describe('Field project v1', () => {
  it('reopens all assets, layer edits, map position and per-photo camera settings', () => {
    const loaded = readProject(writeProject(project))
    expect(loaded.sheets).toEqual([sheet])
    expect(loaded.forms).toEqual([form])
    expect(loaded.camera).toEqual(camera)
    const lead = loaded.notes[0]
    expect(lead.ink).toEqual(ink)
    expect(lead.capture).toEqual(n.capture)
    expect(album('image', photos('image', lead).reverse()).capture).toEqual({ fov: 21 })
    expect(initialAlignment(loaded.scene!, true, lead.alignment)).toEqual(alignment)
    expect(album('image', photos('image', lead).reverse()).alignment?.bearing).toBe(34)
    const other = plain()
    other.terrain.heights[0] = 12
    expect(gridKey(other)).not.toBe(alignment.grid)
    expect(initialAlignment(other, true, lead.alignment).bearing).toBe(0)
  })
  it('keeps unrelated device records and templates separate on re-export', () => {
    const session = openSession(project, ['one', 'unrelated'], [form, { ...form, id: 'local_only' }])
    const scope = inProject(session)
    expect(['one', 'unrelated', 'new'].filter(scope.record)).toEqual(['one', 'new'])
    expect(scope.template(form)).toBe(true)
    expect(scope.template({ ...form, id: 'local_only' })).toBe(false)
    expect(inProject({ ...session, includeAll: true }).record('unrelated')).toBe(true)
    expect(writeProject({ ...project, ...session })).not.toContain('outside')
  })
  it('keeps camera alignment, local identities and photos out of small links', () => {
    const shared = readFieldLink(fieldLink({ camera, notes: [n] }), () => 'new')
    expect(shared.notes?.[0].alignment).toBeUndefined()
    expect(shared.notes?.[0].capture).toBeUndefined()
    expect(shared.notes?.[0].image).toBeUndefined()
    expect(shared.notes?.[0].id).toBe('new')
  })
  it('rejects invalid files and conflicting template definitions before merge', () => {
    expect(() => readProject('{"format":"pgmaps-field-project","version":2}')).toThrow()
    expect(() => writeProject({ ...project, notes: [{ ...n, alignment: { ...alignment, fov: -1 } }] })).toThrow()
    expect(() => writeProject({ ...project, camera: { ...camera, lat: 150 } })).toThrow()
    expect(() => writeProject({ ...project, sheets: Array(9).fill(sheet) })).toThrow()
    expect(() => mergeForms([form], [{ ...form, title: 'Changed' }])).toThrow()
    expect(mergeForms([form], [form])).toHaveLength(1)
  })
  it('scales and moves original and legacy marks without distorting them at the edge', () => {
    const result = transformMark(
      asMark([
        [0.2, 0.4],
        [0.5, 0.8],
      ]),
      2,
      -1,
      2,
    )
    expect(validInk([result])).toBe(true)
    expect(result.points[1][0]).toBeCloseTo(1)
    expect(result.points[0][1]).toBeCloseTo(0)
    expect(result.points[1][1]).toBeCloseTo(0.8)
    const label = transformMark(mark('Text', '#445566', 'Bridge', [[0.6, 0.2]]), 0, 0, 30)
    expect(label.size).toBe(4)
    expect(validInk([label])).toBe(true)
    expect(validInk([{ ...label, size: 10 }])).toBe(false)
  })
})
