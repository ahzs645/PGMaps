import { Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { annotation, drawSelection } from './annotations'
import { DEFAULT_VIEW, DEPTH_SCALE, depthText, drawnDepth, NETWORKS, networks, type View } from './cityModel'
import { cityNetworks } from './networks'
import { networkPath } from './networkPath'
import { cityPicking } from './picking'
import type { CityData, CityMain, XY } from './sceneData'
import { makeGround, meshHeight, sceneUniforms } from './terrain'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const current: CityData = corridorJson('city-8km/downtown.json')
const ground = makeGround(corridorJson('city-8km/relief.json'))

it('sizes each ribbon after dropping duplicate points and avoids the reserved 16-bit restart index', () => {
  const flat = makeGround({ origin: current.origin, side: 2, spacing: 200, elevations: [0, 0, 0, 0] })
  // No grid crossings within this triangle. Each step adds exactly four vertices.
  const path: XY[] = Array.from({ length: 16385 }, (_, i) => [1 + (i % 2), 1])
  const data: CityData = {
    ...current,
    mains: [
      {
        ...current.mains[0],
        kind: 'water',
        path: [
          [1, 1],
          [1, 1],
        ],
      },
      { ...current.mains[0], kind: 'water', path, year: null },
      { ...current.mains[0], kind: 'storm', path: path.slice(1) },
    ],
  }
  const model = cityNetworks(data, flat, sceneUniforms())
  const geometry = (kind: keyof typeof NETWORKS) => model.objects[networks.indexOf(kind)].geometry
  const water = geometry('water'),
    storm = geometry('storm'),
    empty = geometry('sanitary')
  expect(water.index!.array).toBeInstanceOf(Uint32Array)
  expect(storm.index!.array).toBeInstanceOf(Uint16Array)
  expect(Array.from(water.index!.array.slice(-6))).toEqual([65532, 65533, 65534, 65534, 65533, 65535])
  expect(storm.index!.array.at(-1)).toBe(65531)
  expect(empty.index!.count).toBe(0)
  expect(empty.getAttribute('position').count).toBe(0)
  expect(Array.from(water.getAttribute('position').array.slice(0, 6))).toEqual([1, -12, 1, 1, -12, 1])
  expect(Array.from(water.getAttribute('other').array.slice(0, 6))).toEqual([2, -12, 1, 2, -12, 1])
  expect(Array.from(water.getAttribute('info').array.slice(0, 16))).toEqual([
    -1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, -1, 1, 1, 0,
  ])
  for (const object of model.objects) {
    object.geometry.dispose()
    object.material.dispose()
  }
})

it('can pick an eligible main projected past the near edge of the terrain', () => {
  const flat = makeGround({ origin: current.origin, side: 2, spacing: 200, elevations: [0, 0, 0, 0] })
  const path: XY[] = [
    [-15, 98],
    [15, 98],
  ]
  const data: CityData = { ...current, mains: [{ ...current.mains[0], kind: 'water', path, year: 1978 }] }
  const model = cityNetworks(data, flat, sceneUniforms())
  const sheet = new Mesh(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new MeshBasicMaterial())
  const camera = new PerspectiveCamera(40, 1, 0.5, 2000)
  camera.position.set(0, 100, 200)
  camera.lookAt(0, 0, 60)
  camera.updateMatrixWorld()
  const pick = cityPicking(data, flat, camera, sheet, sheet, model.pickRibbon, () => 172)
  pick.resize(500, 500)
  const pixel = pick.project([0, 98], -NETWORKS.water.level)
  const at = pick.locate(pixel)
  expect(at).toBeNull()
  const view: View = { ...DEFAULT_VIEW, mode: 'overview', installed: 1978 }
  const hit = (v: View) => pick.hit(pixel, at, v, [0, 60], false, [])
  expect(hit(view)).toEqual({ kind: 'main', index: 0 })
  expect(hit({ ...view, installed: 1977 })).toBeNull()
  expect(hit({ ...view, mode: 'surface' })).toBeNull()
  for (const object of [...model.objects, sheet]) {
    object.geometry.dispose()
    object.material.dispose()
  }
})

it('keeps each main at its tier, or at its recorded depth, below the triangle mesh throughout its run', () => {
  let worst = 0,
    planError = 0
  for (const main of current.mains) {
    const path = networkPath(ground.grid, main)
    const [start, end] = drawnDepth(main)
    let length = 0,
      original = 0
    for (let i = 1; i < main.path.length; i++) {
      const [x, z] = main.path[i - 1],
        [endX, endZ] = main.path[i]
      original += Math.hypot(endX - x, endZ - z)
    }
    for (let i = 1; i < path.length; i++) {
      const [x, y, z] = path[i - 1],
        [endX, endY, endZ] = path[i]
      const step = Math.hypot(endX - x, endZ - z)
      const middle = length + step / 2
      length += step
      const surface = meshHeight(ground.grid, (x + endX) / 2, (z + endZ) / 2)
      worst = Math.max(worst, Math.abs(surface - (y + endY) / 2 - start - ((end - start) * middle) / original))
    }
    planError = Math.max(planError, Math.abs(length - original))
  }
  expect(worst).toBeLessThan(1e-6)
  expect(planError).toBeLessThan(1e-6)
})

it('draws only a sewer at its recorded depth, and says the depth itself', () => {
  const main: CityMain = { ...current.mains[0], kind: 'sanitary', depth: [2.44, 3.1] }
  expect(drawnDepth(main)).toEqual([2.44 * DEPTH_SCALE, 3.1 * DEPTH_SCALE])
  expect(drawnDepth({ ...main, depth: undefined })).toEqual([NETWORKS.sanitary.level, NETWORKS.sanitary.level])
  expect(drawnDepth({ ...main, kind: 'storm' })).toEqual([NETWORKS.storm.level, NETWORKS.storm.level])
  expect(depthText(main)).toBe('2.4 to 3.1 m')
  expect(depthText({ ...main, depth: [3.1, 3.12] })).toBe('3.1 m')
  expect(depthText({ ...main, depth: undefined })).toBeNull()
})

it('picks and highlights the corrected ribbon over the 329 m dip, retaining ids and dash phase', () => {
  const main = current.mains.find((m) => m.id === 71700 && m.kind === 'water')!
  const path = main.path.slice(3, 5)
  const [a, b] = path
  const years = { water: 1955, transmission: 1960, otherWater: 1972, storm: null, sanitary: 2025 }
  const mains = networks.map(
    (key): CityMain => ({
      ...main,
      kind: key === 'storm' || key === 'sanitary' ? key : 'water',
      waterClass: key === 'transmission' ? 'transmission' : key === 'otherWater' ? 'other' : 'distribution',
      path,
      year: years[key],
    }),
  )
  const data = { ...current, mains }
  const model = cityNetworks(data, ground, sceneUniforms())
  const trace = annotation(ground)
  // The endpoint chord cleared the terrain by 1.16 m one quarter of the way along.
  const x = a[0] * 0.75 + b[0] * 0.25,
    z = a[1] * 0.75 + b[1] * 0.25
  const surface = meshHeight(ground.grid, x, z)
  const previous = ground.surface(a) * 0.75 + ground.surface(b) * 0.25 - NETWORKS.water.level
  expect(previous).toBeGreaterThan(surface)
  const camera = new PerspectiveCamera(50, 1, 0.5, 2000)
  camera.position.set(x + 300, surface + 100, z)
  camera.lookAt(x, surface, z)
  camera.updateMatrixWorld()
  const pick = (height: number, view: View = DEFAULT_VIEW) => {
    const p = new Vector3(x, height, z).project(camera)
    const pixel: XY = [500 * (1 + p.x), 500 * (1 - p.y)]
    return model.pickRibbon(camera, 1000, 1000, 320, pixel, view, [x, z], 2)
  }
  expect(pick(previous)).toBe(-1)
  for (const [index, kind] of networks.entries()) {
    const ribbon = model.objects[index]
    const info = ribbon.geometry.getAttribute('info')
    const position = ribbon.geometry.getAttribute('position')
    expect(pick(surface - NETWORKS[kind].level)).toBe(index)
    expect(ribbon.material.uniforms.period.value).toBe(NETWORKS[kind].dash)
    for (const installed of [1955, 2024, 2025, null]) {
      const view = { ...DEFAULT_VIEW, installed }
      model.show(view, null, null)
      const year = years[kind]
      const visible = installed === null || year === null || year <= installed
      expect(pick(surface - NETWORKS[kind].level, view)).toBe(visible ? index : -1)
      expect(ribbon.geometry.getAttribute('position')).toBe(position)
      expect(ribbon.geometry.getAttribute('info')).toBe(info)
      expect(ribbon.material.uniforms.installed.value).toBe(installed ?? 0)
      expect(ribbon.material.uniforms.undatedTint.value.getHexString('srgb-linear')).toBe('a9abb7')
      expect(ribbon.material.uniforms.tint.value.getHexString('srgb-linear')).toBe(NETWORKS[kind].colour.slice(1))
    }
    drawSelection(data, { kind: 'main', index }, trace)
    const highlight = trace.line.geometry.getAttribute('position')
    expect(highlight.count).toBe(position.count / 2)
    for (let i = 0; i < position.count; i += 2) {
      const point = new Vector3().fromBufferAttribute(position, i)
      expect(point).toEqual(new Vector3().fromBufferAttribute(highlight, i / 2))
      expect(info.getZ(i)).toBe(index)
      expect(info.getW(i)).toBe(years[kind] ?? 0)
      expect(info.getW(i + 1)).toBe(years[kind] ?? 0)
      expect(info.getY(i)).toBeCloseTo(Math.hypot(point.x - a[0], point.z - a[1]), 3)
    }
  }
  for (const object of [...model.objects, trace.line, trace.marks]) {
    object.geometry.dispose()
    object.material.dispose()
  }
})
