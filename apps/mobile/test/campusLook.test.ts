import { describe, expect, it } from 'vitest'
import { eyeOf } from '@/pages/dev-indoor-maps/hallMesh'
import { roofMaterial } from '@/pages/dev-indoor-maps/buildingMaterials'
import { lngLat } from '@/pages/dev-indoor-maps/mercator'
import { ranksWithout } from '@/pages/dev-indoor-maps/roomLabels'
import { tiltZoom } from '../src/components/native/tiltZoom'
import { tiltZoom as androidTiltZoom } from '../src/components/native/tiltZoom.android'
import { readCampusChoices } from '../src/indoor/catalogue'
import { campusGrounds } from '../src/indoor/grounds'
import { floorMatrix } from '../src/indoor/meshCamera'
import { campusRoofs } from '../src/indoor/nativeFloor'
import { roadLabelAnchor } from '../src/maps/labelAnchor'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

describe('how the campus is drawn, as the phone keeps it', () => {
  it('survives a restart, and is left out while it is the usual one', () => {
    const campus = readCampusChoices({ look: 'real', labelsOff: ['rooms', 'rooms', 'nothing'] })
    expect(campus).toEqual({ look: 'real', labelsOff: ['rooms'] })
    expect(parseAppState(serializeAppState({ ...EMPTY_STATE, campus })).campus).toEqual(campus)
    for (const raw of [undefined, null, 'real', {}, { look: 'simple', labelsOff: [] }, { look: 1, labelsOff: 'rooms' }])
      expect(readCampusChoices(raw)).toBeUndefined()
  })

  it('takes a group of labels off by its ranks', () => {
    expect([...ranksWithout(new Set(['washrooms']))]).toEqual(['amenity'])
    expect(ranksWithout(new Set(['rooms'])).has('number')).toBe(true)
    expect(ranksWithout(new Set(['buildings', 'parking'])).size).toBe(0)
  })
})

it('sends the grounds with the painted stalls and only the buildings the phone has no outline for', () => {
  const { features } = JSON.parse(campusGrounds()) as GeoJSON.FeatureCollection
  const count = (kind: string) => features.filter(({ properties }) => properties!.kind === kind).length
  for (const kind of ['grass', 'road', 'parking', 'walk', 'stall', 'building'])
    expect(count(kind), kind).toBeGreaterThan(0)
  const [lng, lat] = (
    features.find(({ properties }) => properties!.kind === 'building')!.geometry as GeoJSON.MultiPolygon
  ).coordinates[0][0][0]
  expect(Math.abs(lng + 122.8137)).toBeLessThan(0.01)
  expect(Math.abs(lat - 53.8925)).toBeLessThan(0.01)
})

it('gives each roof its real material beside the plain colour', () => {
  const at = [
    [0, 0],
    [4, 0],
    [0, 4],
  ]
  const [roof, ...more] = campusRoofs({
    positions: new Float32Array(at.flatMap(([x, z]) => [x, 6, z])),
    indices: new Uint32Array([0, 1, 2]),
    colors: new Uint8Array(at.flatMap(() => [188, 214, 223])),
  } as Parameters<typeof campusRoofs>[0])
  expect(more).toHaveLength(0)
  const { light, dark } = roofMaterial(4 / 3, 4 / 3)
  expect(roof.properties).toMatchObject({ height: 6, colour: '#bcd6df', real: light, realDark: dark })
})

describe('the ground under the street names', () => {
  const layer = (id: string, type: string, source?: string) => ({ id, type, 'source-layer': source })
  it('goes over the roads and under the first label after them', () => {
    const layers = [
      layer('water_name', 'symbol', 'water_name'),
      layer('road', 'line', 'transportation'),
      layer('rail', 'line', 'transportation'),
      layer('boundary', 'line', 'boundary'),
      layer('street_name', 'symbol', 'transportation_name'),
      layer('town', 'symbol', 'place'),
    ]
    expect(roadLabelAnchor({ layers })).toBe('street_name')
  })
  it('has no place on a photograph', () => {
    expect(roadLabelAnchor({ layers: [layer('imagery', 'raster')] })).toBeUndefined()
    expect(roadLabelAnchor(null)).toBeUndefined()
  })
})

describe('the camera', () => {
  it('asks iOS for the zoom that a change of tilt would otherwise move', () => {
    // The binding keeps the height for the old tilt: 42 degrees to flat lands log2(1 / cos 42) closer.
    const landed = (asked: number, from: number, to: number) =>
      asked + Math.log2(Math.cos((to * Math.PI) / 180) / Math.cos((from * Math.PI) / 180))
    for (const [from, to] of [
      [42, 0],
      [0, 42],
      [42, 42],
    ])
      expect(landed(tiltZoom(17.8, from, to), from, to)).toBeCloseTo(17.8)
    expect(tiltZoom(17.8, 42, 0)).toBeCloseTo(17.372, 3)
    expect(androidTiltZoom(17.8, 42, 0)).toBe(17.8)
  })

  it('stands where the tall halls look for it', () => {
    const centre = lngLat([0.1589, 0.3254])
    const camera = {
      center: centre,
      zoom: 19.4,
      bearing: 0,
      pixelRatio: 1,
      focal: 1300,
      anchor: [200, 400] as [number, number],
    }
    const flat = eyeOf(floorMatrix({ ...camera, pitch: 0 }, 400, 800))
    const tilted = eyeOf(floorMatrix({ ...camera, pitch: 42 }, 400, 800))
    const away = 1300 / (512 * 2 ** 19.4)
    expect((flat[1] - 0.3254) / away).toBeCloseTo(0, 3)
    expect(flat[2] / away).toBeCloseTo(1, 3)
    // To the south of what it looks at, and lower.
    expect((tilted[1] - 0.3254) / away).toBeCloseTo(Math.sin((42 * Math.PI) / 180), 3)
    expect(tilted[2] / away).toBeCloseTo(Math.cos((42 * Math.PI) / 180), 3)
  })
})
