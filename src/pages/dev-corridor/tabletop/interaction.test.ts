import { Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { checkedGrid, models, type NodeXY } from './catalogue'
import { frame, type SiteMap, type Way } from './landmarks'
import { mappedPick } from './mappedPick'
import { baseM, makePlate, releasePlate } from './model'
import { levelTarget, placementGuide } from './placement'

const tap: NodeXY = [15.25, 15.3]
const road: Way = {
  id: 1,
  name: 'Test',
  layer: 'road',
  paths: [
    [
      [9, 1],
      [9, 29],
    ],
    [
      [18.75, 1],
      [18.75, 29],
    ],
  ],
}

function site(height: (x: number, y: number) => number | null = (x) => 1000 + x) {
  const site = 'gibraltar'
  const grid = checkedGrid(site, {
    site,
    columns: 31,
    rows: 31,
    step: 10,
    centre: [0, 0],
    west: 0,
    north: 0,
    epsg: 32610,
    dm: Array.from({ length: 31 * 31 }, (_, i) => height(i % 31, Math.floor(i / 31))),
    total: 961,
    supported: 930,
    tiles: ['test'],
    survey: 2024,
  })
  const plate = makePlate({ kind: 'mine', id: site, grid }, 1.5)
  const map: SiteMap = { ...frame(grid), features: [road], retrieved: '2025' }
  // Portrait phone, 3.5 CSS pixels per grid interval at zoom 1.
  const width = 342,
    heightPx = 452,
    unit = grid.step / models[site].scale / (2 * 3.5)
  const camera = new OrthographicCamera(-width * unit, width * unit, heightPx * unit, -heightPx * unit, 0.005, 6)
  const view = { camera, surface: plate.root.getObjectByName('Terrain')!, vertical: 1.5, width, height: heightPx }
  function aim(zoom: number, tilt = false) {
    camera.position.set(0, baseM + 1, tilt ? 1 : 0)
    camera.up.set(0, 0, -1)
    camera.lookAt(0, baseM, 0)
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return view
  }
  return { grid, map, aim, release: () => releasePlate(plate) }
}

describe('Picking on the projected mine surface', () => {
  it('allows a 12.25 px touch miss, preserving the part and the separate desktop tolerance', () => {
    const { grid, map, aim, release } = site()
    expect(mappedPick(grid, tap, map, ['road'])).toBeUndefined()
    expect(mappedPick(grid, tap, map, ['road'], aim(1))).toEqual({ way: road, part: 1 })
    expect(mappedPick(grid, tap, map, ['water'], aim(1))).toBeUndefined()
    expect(mappedPick(grid, tap, map, ['road'], aim(1.25))).toBeUndefined()
    expect(mappedPick(grid, [27, 13], map, ['road'], aim(0.4))).toBeUndefined()
    release()
  })
  it('ranks fragments by visible distance when the camera tilts', () => {
    const { grid, map, aim, release } = site()
    map.features = [
      {
        ...road,
        paths: [
          road.paths[1],
          [
            [4, 19.55],
            [26, 19.55],
          ],
        ],
      },
    ]
    expect(mappedPick(grid, tap, map, ['road'], aim(1))?.part).toBe(0)
    expect(mappedPick(grid, tap, map, ['road'], aim(1, true))?.part).toBe(1)
    release()
  })
  it('rejects taps on or across display fill and a line behind a ridge', () => {
    const gap = site((x) => (x === 17 ? null : 1000 + x))
    expect(mappedPick(gap.grid, [17, 15], gap.map, ['road'], gap.aim(1))).toBeUndefined()
    expect(mappedPick(gap.grid, tap, gap.map, ['road'], gap.aim(1))).toBeUndefined()
    gap.release()
    const ridge = site((_, y) => (y === 15 ? 1250 : 1000))
    ridge.map.features = [
      {
        ...road,
        paths: [
          [
            [5, 13.25],
            [25, 13.25],
          ],
        ],
      },
    ]
    expect(mappedPick(ridge.grid, [15, 17.75], ridge.map, ['road'], ridge.aim(1, true))).toBeUndefined()
    ridge.release()
  })
})

describe('WebXR placement guide', () => {
  it('requires a steady, nearly horizontal hit and resets after a gap or a jump', () => {
    const pose = (degrees = 0, x = 0, y = 0) =>
      new Float32Array(new Matrix4().makeRotationX((degrees * Math.PI) / 180).setPosition(x, y, -1).elements)
    const target = levelTarget()
    expect(target(0, pose())).toBeUndefined()
    expect(target(100, pose(3))).toBeUndefined()
    expect(target(200, pose(4, 0.008))?.x).toBeCloseTo(0.002, 4)
    expect(target(220, pose(6))).toBeUndefined()
    expect(target(240, pose())).toBeUndefined()
    expect(target(320, pose())).toBeUndefined()
    expect(target(450, pose())).toBeUndefined()
    expect(target(550, pose())).toBeUndefined()
    expect(target(650, pose(0, 0.04))).toBeUndefined()
    expect(target(750, pose(0, 0.04))).toBeUndefined()
    expect(target(850, pose(0, 0.04, 0.01))).toBeUndefined()
    expect(target(950, pose(0, 0.04, 0.01))).toBeUndefined()
    expect(target(1050, pose(0, 0.04, 0.01))?.z).toBe(-1)
    expect(target(1060)).toBeUndefined()
    expect(target(1070, pose())).toBeUndefined()
  })
  it.each([
    [0.501, 0.293],
    [0.06, 0.5],
  ])('draws a level, open footprint of %s by %s metres', (x, z) => {
    const mesh = new Mesh(placementGuide(new Vector3(x, 0.2, z)), new MeshBasicMaterial())
    mesh.geometry.computeBoundingBox()
    const size = mesh.geometry.boundingBox!.getSize(new Vector3())
    expect(size.x).toBeCloseTo(x, 6)
    expect(size.y).toBeCloseTo(0, 6)
    expect(size.z).toBeCloseTo(z, 6)
    const hit = (at: number) => new Raycaster(new Vector3(at, 1, 0), new Vector3(0, -1, 0)).intersectObject(mesh)
    expect(hit(0)).toHaveLength(0)
    expect(hit(x / 2 - 0.001)).not.toHaveLength(0)
    expect(hit(x / 2 + 0.001)).toHaveLength(0)
    mesh.geometry.dispose()
    mesh.material.dispose()
  })
})
