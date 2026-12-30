import { Float32BufferAttribute, Mesh, PerspectiveCamera, PlaneGeometry } from 'three'
import { expect, it } from 'vitest'
import { DEFAULT_VIEW, type View } from './cityModel'
import { cityPicking } from './picking'
import type { CityData, XY } from './sceneData'
import { makeGround } from './terrain'

const far: XY = [0, -1500]
const data: CityData = {
  origin: [0, 0],
  bounds: [-2000, -2000, 2000, 2000],
  asOf: '2026-12-29',
  buildings: [
    { id: 1, name: '', kind: '', rings: [], at: [0, 0], height: 1, ground: 0, area: 1, year: 2000, zone: '' },
  ],
  trees: [{ at: far, species: '', height: 5 }],
  places: [{ at: far, name: 'Civic', kind: 'civic' }],
  roads: [
    {
      kind: 'street',
      name: 'Distant',
      path: [
        [-20, -1500],
        [20, -1500],
      ],
    },
    {
      kind: 'street',
      name: 'Crosses eye plane',
      path: [
        [0, 220],
        [0, 50],
      ],
    },
  ],
  zones: [
    {
      at: far,
      code: 'P',
      rings: [
        [
          [-20, -1530],
          [20, -1530],
          [20, -1470],
          [-20, -1470],
        ],
      ],
    },
  ],
  parks: [],
  flood: [],
  rivers: [],
  lights: [],
  addresses: [],
  mains: [],
}
const ground = makeGround({ origin: data.origin, side: 2, spacing: 4000, elevations: [0, 0, 0, 0] })

function sheet(y: number) {
  const geometry = new PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2).translate(0, y, 0)
  geometry.setAttribute('info', new Float32BufferAttribute(4 * 3, 3))
  return new Mesh(geometry)
}

function fixture(current = 1, earlier = 1) {
  const camera = new PerspectiveCamera(40, 1, 0.5, 18000)
  camera.position.set(0, 60, 185)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  let distance = camera.position.length()
  const pick = cityPicking(
    data,
    ground,
    camera,
    sheet(current),
    sheet(0),
    () => -1,
    () => distance,
  )
  pick.resize(800, 800)
  pick.archive(sheet(earlier))
  const hit = (at: XY, layer: keyof View['shown'], changes?: Partial<View>) => {
    const height = layer === 'places' ? 10 : layer === 'trees' ? 5 : 0
    const point = pick.project(at, height)
    const terrain = pick.locate(point)
    expect(terrain).not.toBeNull()
    const shown = { ...DEFAULT_VIEW.shown, buildings: false, trees: false, roads: false, places: false, [layer]: true }
    return pick.hit(point, terrain, { ...DEFAULT_VIEW, mode: 'surface', shown, ...changes }, [0, 0], false, [])
  }
  return { hit, extendHorizon: () => (distance = 1100) }
}

it('rejects a buried face without falling through to the other edition', () => {
  const { hit } = fixture(1, -1)
  expect(hit([-10, 0], 'buildings', { split: 50 })).toBeNull()
  expect(hit([10, 0], 'buildings', { split: 50 })).toEqual({ kind: 'buildings', index: 0 })
  expect(hit([10, 0], 'buildings', { through: 1999 })).toBeNull()
  const reversed = fixture(-1, 1)
  expect(reversed.hit([10, 0], 'buildings', { split: 50 })).toBeNull()
  expect(reversed.hit([-10, 0], 'buildings', { split: 50 })).toEqual({ kind: 'archive', index: 0 })
})

it('keeps the ground available to the profile tool while ignoring fully faded hits', () => {
  const { hit, extendHorizon } = fixture()
  const layers = ['roads', 'zones', 'trees', 'places', 'buildings'] as const
  for (const layer of layers) expect(hit(far, layer)).toBeNull()
  expect(hit(far, 'buildings', { split: 100 })).toBeNull()
  extendHorizon()
  for (const layer of layers) expect(hit(far, layer)).toEqual({ kind: layer, index: 0 })
  expect(hit(far, 'buildings', { split: 100 })).toEqual({ kind: 'archive', index: 0 })
})

it('does not project a road behind the eye across its visible endpoint', () => {
  const { hit } = fixture()
  expect(hit([0, 20], 'roads')).toBeNull()
  expect(hit([0, 60], 'roads')).toEqual({ kind: 'roads', index: 1 })
})
