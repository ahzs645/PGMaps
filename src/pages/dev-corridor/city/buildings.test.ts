import { PlaneGeometry, Ray, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { cityBuildings } from './buildings'
import { meshIndex } from './meshIndex'
import type { CityBuilding, CityData } from './sceneData'
import type { BuildingArchive } from './history'
import { makeGround, sceneUniforms } from './terrain'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const current: CityData = corridorJson('city-8km/downtown.json')
const archive: BuildingArchive = corridorJson('city-8km/history/odb-v3.json')
const data = { ...current, archive: archive.buildings }
const ground = makeGround(corridorJson('city-8km/relief.json'))

it.each([false, true])('every triangulated roof faces the sky (archive %s)', (archived) => {
  const { solids, lines } = cityBuildings(data, ground, sceneUniforms(), archived)
  const geometry = solids.geometry
  const normals = geometry.getAttribute('normal')
  const positions = geometry.getAttribute('position')
  const faces = geometry.getIndex()!
  const labels = geometry.getAttribute('info')
  const source = archived ? data.archive : data.buildings
  const roofs = new Set<number>()
  let inverted = 0
  for (let i = 0; i < faces.count; i += 3) {
    // Points in one line can give a triangle with no area, which has no side to face.
    const corners = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(positions, faces.getX(i + k)))
    if (corners[1].sub(corners[0]).cross(corners[2].sub(corners[0])).length() < 0.001) continue
    // The renderer keeps vertices shared across each flat roof and separate from its walls.
    const vertex = faces.getX(i)
    const y = normals.getY(vertex)
    const id = labels.getX(vertex)
    const draped = source[id].height === null
    if (!draped && Math.abs(y) < 0.5) continue
    roofs.add(id)
    if (draped ? y <= 0 : y < 0.999) inverted++
  }
  expect(inverted).toBe(0)
  expect(roofs.size).toBe(archived ? data.archive.length : data.buildings.length)
  for (const object of [solids, lines]) {
    object.geometry.dispose()
    object.material.dispose()
  }
})

const down = (x: number, z: number) => new Ray(new Vector3(x, 200, z), new Vector3(0, -1, 0))

it('keeps undated and dated markings on the terrain, pickable without walls or projected shadows', () => {
  // The same triangle diagonals as terrain.ts. Intersect the real planes independently of the drape logic.
  const divisions = ground.grid.side - 1
  const span = divisions * ground.grid.spacing
  const sheet = new PlaneGeometry(span, span, divisions, divisions).rotateX(-Math.PI / 2)
  const nodes = sheet.getAttribute('position')
  for (let i = 0; i < nodes.count; i++) nodes.setY(i, ground.surface([nodes.getX(i), nodes.getZ(i)]))
  const terrainHit = meshIndex(sheet, true)
  const markings = [...data.buildings, ...data.archive].filter((b) => b.height === null)
  const courtyard: CityBuilding = {
    ...markings[0],
    year: 1942,
    rings: [
      [
        [-40, -40],
        [40, -40],
        [40, 40],
        [-40, 40],
        [-40, -40],
      ],
      [
        [-5, -5],
        [-5, 5],
        [5, 5],
        [5, -5],
        [-5, -5],
      ],
    ],
  }
  const buildings = [...markings, courtyard]
  const { solids, lines } = cityBuildings({ ...data, buildings }, ground, sceneUniforms())
  const pos = solids.geometry.getAttribute('position')
  const projection = solids.geometry.getAttribute('roofHeight')
  const info = solids.geometry.getAttribute('info')
  expect(Array.from(projection.array).every((h) => h === -1)).toBe(true)
  for (const object of [solids, lines]) {
    const index = object.geometry.getIndex()!
    const step = object === solids ? 3 : 2
    let worst = 0,
      minimumUp = Infinity,
      perimeter = 0
    for (let i = 0; i < index.count; i += step) {
      const a = new Vector3().fromBufferAttribute(pos, index.getX(i))
      const b = new Vector3().fromBufferAttribute(pos, index.getX(i + 1))
      const centre = a.clone().add(b)
      if (step === 3) {
        const c = new Vector3().fromBufferAttribute(pos, index.getX(i + 2))
        centre.add(c)
        minimumUp = Math.min(minimumUp, b.sub(a).cross(c.sub(a)).y)
      } else if (info.getX(index.getX(i)) === markings.length) {
        perimeter += Math.hypot(a.x - b.x, a.z - b.z)
      }
      centre.divideScalar(step)
      const terrain = terrainHit(down(centre.x, centre.z))!
      worst = Math.max(worst, Math.abs(centre.y - terrain.point.y - 0.25))
    }
    expect(worst).toBeLessThan(0.001)
    if (step === 3) expect(minimumUp).toBeGreaterThan(0)
    if (step === 2) expect(perimeter).toBeCloseTo(360)
  }
  const pick = meshIndex(solids.geometry, true)
  // Points inside the previously buried portions of George St Parkade, Fire Hall #1 and an archive footprint.
  for (const [x, z, id] of [
    [108, 372, 189015],
    [-1597, 1217, 153820],
    [-121, 233, 886549],
  ]) {
    const hit = pick(down(x, z))!
    expect(buildings[info.getX(hit.vertex)].id).toBe(id)
    expect(hit.point.y).toBeCloseTo(terrainHit(down(x, z))!.point.y + 0.25, 4)
  }
  expect(pick(down(0, 0))).toBeNull()
  expect(info.getY(pick(down(17, 8))!.vertex)).toBe(1942)
  sheet.dispose()
  for (const object of [solids, lines]) {
    object.geometry.dispose()
    object.material.dispose()
  }
})
