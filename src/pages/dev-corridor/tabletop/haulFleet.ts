import {
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three'
import { solidGeometry } from '@/lib/three/solidGeometry'
import { excavatorModel, haulTruckModel, tipHinge } from '../vehicles'
import { models, sampleAt, type Ground, type NodeXY } from './catalogue'
import { cycle, haulRoutes, trucksOn, truckAt } from './haulRoutes'
import type { SiteMap } from './landmarks'
import { nodePoint } from './model'

/** Metres of a truck, and how many pixels long it is at least: true to size once the camera is close enough. */
const LONG = 13,
  WIDE = 7.6,
  PIXELS = 28
const RAISED = (48 * Math.PI) / 180

/** The haul trucks of a mine and a digger where each route loads, over the plate rather than part of it. */
export function haulFleet(grid: Ground, map: SiteMap | null, vertical: number) {
  const routes = haulRoutes(grid, map)
  const trucks = routes.flatMap((route) => {
    const count = trucksOn(route)
    return Array.from({ length: count }, (_, i) => ({ route, start: (cycle(route) * i) / count }))
  })
  const root = new Group()
  root.name = 'Haul trucks'
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: DoubleSide })
  const parts: BufferGeometry[] = []
  function batch(geometry: BufferGeometry, count: number) {
    const mesh = new InstancedMesh(geometry, material, count)
    // They move every frame, so a box measured once would hide them at the edge of the view.
    mesh.frustumCulled = false
    parts.push(geometry)
    root.add(mesh)
    return mesh
  }
  const model = haulTruckModel()
  const chassis = batch(solidGeometry(model.chassis), trucks.length)
  const body = batch(solidGeometry(model.body), trucks.length)
  const load = batch(solidGeometry(model.load), trucks.length)
  const diggers = batch(solidGeometry(excavatorModel()), routes.length)

  const unit = 1 / models[grid.site].scale
  const up = new Vector3(0, 1, 0)
  const [ahead, right, over, spot] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
  const [stand, turned, tipped, back, forth] = [
    new Matrix4(),
    new Quaternion(),
    new Matrix4(),
    new Matrix4().makeTranslation(0, tipHinge.z, -tipHinge.y),
    new Matrix4().makeTranslation(0, -tipHinge.z, tipHinge.y),
  ]
  const size = new Vector3()

  /** Stand a machine on the ground, its nose along `ahead`. */
  function place(at: NodeXY, z: number, scale: number) {
    const metres = scale / unit
    const height = sampleAt(grid, at)
    spot.copy(nodePoint(grid, at[0], at[1], Math.max(z, height ?? z), vertical))
    // Raise it where the ground under its corners would come through, short of floating beside a pit wall.
    let lift = 0
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        over
          .copy(spot)
          .addScaledVector(ahead, (y * scale * LONG) / 2.6)
          .addScaledVector(right, (x * scale * WIDE) / 2.4)
        const col = over.x / unit / grid.step + (grid.columns - 1) / 2
        const row = over.z / unit / grid.step + (grid.rows - 1) / 2
        const under = sampleAt(grid, [col, row])
        if (under !== null) lift = Math.max(lift, nodePoint(grid, col, row, under, vertical).y - over.y)
      }
    spot.y += Math.min(lift, metres * unit * 2.5)
    over.crossVectors(right, ahead).normalize()
    stand.makeBasis(right, over, ahead.clone().negate())
    turned.setFromRotationMatrix(stand)
    stand.compose(spot, turned, size.setScalar(scale))
  }
  /** Turn `ahead` and `right` to face along a route at a point, `way` degrees of the way round to coming back. */
  function face({ x, y, z, gap }: (typeof routes)[number], at: number, way: number, metres: number) {
    const last = x.length - 1
    const half = Math.max(1, metres / 2 / gap)
    const read = (values: number[], i: number) => {
      const n = Math.max(0, Math.min(last, i))
      const k = Math.min(last - 1, Math.floor(n))
      return values[k] + (values[k + 1] - values[k]) * (n - k)
    }
    const [a, b] = [Math.max(0, at - half), Math.min(last, at + half)]
    ahead
      .copy(nodePoint(grid, read(x, b), read(y, b), read(z, b), vertical))
      .sub(nodePoint(grid, read(x, a), read(y, a), read(z, a), vertical))
    const climb = ahead.y
    ahead.y = 0
    const run = ahead.length()
    ahead.normalize()
    const side = right.crossVectors(ahead, up).clone()
    // Keep to the right, across to the other side while it turns.
    const lane = Math.min(metres * 0.32, grid.step) * way
    const spotted: NodeXY = [read(x, at) + (side.x * lane) / grid.step, read(y, at) + (side.z * lane) / grid.step]
    const angle = ((1 - way) / 2) * Math.PI
    ahead.applyAxisAngle(up, angle)
    ahead.y = (climb / run) * Math.cos(angle)
    ahead.normalize()
    right.crossVectors(ahead, up).normalize()
    return { at: spotted, z: read(z, at) }
  }

  return {
    root,
    count: trucks.length,
    /** Move everything to a moment, for a view with this many metres of ground to a pixel. */
    show(seconds: number, metresPerPixel: number) {
      const drawn = Math.max(1, (PIXELS * metresPerPixel) / LONG)
      const scale = drawn * unit
      trucks.forEach(({ route, start }, i) => {
        const truck = truckAt(route, seconds + start)
        const { at, z } = face(route, truck.at, truck.way, LONG * drawn)
        place(at, z, scale)
        chassis.setMatrixAt(i, stand)
        tipped.makeRotationX(truck.tip * RAISED)
        tipped.premultiply(back).multiply(forth).premultiply(stand)
        body.setMatrixAt(i, tipped)
        if (truck.load < 0.02) tipped.makeScale(0, 0, 0)
        else {
          // The heap grows from the floor of the body.
          const part = truck.load
          tipped.multiply(new Matrix4().makeTranslation(0, 3.2 * (1 - part), 0))
          tipped.multiply(new Matrix4().makeScale(0.6 + 0.4 * part, part, 0.6 + 0.4 * part))
        }
        load.setMatrixAt(i, tipped)
      })
      routes.forEach((route, i) => {
        const { at, z } = face(route, 0, 1, LONG * drawn)
        // It stands past the end of the road, facing the truck it loads.
        const away = (LONG * drawn * 1.15) / grid.step
        const beside: NodeXY = [
          at[0] - (ahead.x / Math.hypot(ahead.x, ahead.z)) * away,
          at[1] - (ahead.z / Math.hypot(ahead.x, ahead.z)) * away,
        ]
        ahead.y = 0
        ahead.normalize()
        right.crossVectors(ahead, up).normalize()
        const height = sampleAt(grid, beside)
        place(height === null ? at : beside, height ?? z, scale * 1.5)
        if (height === null) stand.makeScale(0, 0, 0)
        diggers.setMatrixAt(i, stand)
      })
      for (const mesh of [chassis, body, load, diggers]) mesh.instanceMatrix.needsUpdate = true
    },
    dispose() {
      for (const mesh of [chassis, body, load, diggers]) mesh.dispose()
      for (const geometry of parts) geometry.dispose()
      material.dispose()
    },
  }
}
