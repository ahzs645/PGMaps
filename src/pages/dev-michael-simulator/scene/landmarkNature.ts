import * as T from 'three'
import type { DrylandBank, DrylandVariant } from '@/lib/trees/dryland'
import { drylandGeometry, drylandMaterial, shadedModel } from '@/lib/trees/drylandMeshes'
import type { Habitat } from '../core/habitat'
import { center, ground } from '../core/trail'
import type { Landscape } from '../core/trip'
import { halfPi, Shapes, tau, type Point } from './shapes'

// Both the moving cable and the stationary buckle end at this point.
export function winchEye(land: Landscape, station: number): Point {
  const s = station + 5.6
  const x = center(land, s) + 2.6
  return [x, ground(land, x, s) + 0.34, -s]
}

// Each seeded Hollow Log is already lying on the ground at its own angle.
// Find the principal horizontal axis before fitting it between the two ends.
function logAngle(p: T.BufferAttribute | T.InterleavedBufferAttribute) {
  let xx = 0,
    xz = 0,
    zz = 0
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i)
    xx += x * x
    xz += x * z
    zz += z * z
  }
  return Math.atan2(2 * xz, xx - zz) / 2
}

type Stone = 'granite' | 'sandstone' | 'scoria' | 'ironstone'

function fitRadii(shape: T.BufferGeometry) {
  shape.center()
  const span = shape.boundingBox!.getSize(new T.Vector3())
  return shape.scale(2 / span.x, 2 / span.y, 2 / span.z)
}

export function landmarkNature(root: T.Group, land: Landscape, bank: DrylandBank | null, habitat: Habitat) {
  // Bake opaque parts into the existing rigid meshes. Reuse one centred
  // copy per recipe seed. drylandGeometry itself points into the shared bank.
  const solids = new Map<DrylandVariant, T.BufferGeometry>()
  function solid(key: Stone | 'log', i: number) {
    if (!bank) return
    const models = bank[key].variants
    const asset = models[i % models.length]
    let shape = solids.get(asset)
    if (!shape) {
      // The smaller companion stones only project to a handful of pixels.
      const source = key === 'ironstone' || key === 'scoria' ? asset.simple : asset.detail
      shape = drylandGeometry(source, { ev: habitat.groundEV }).clone()
      if (key === 'log') shape.rotateY(logAngle(shape.attributes.position))
      solids.set(asset, fitRadii(shape))
    }
    return shape
  }

  function rock(g: Shapes, key: Stone, i: number, at: Point, radii: Point, tilt: Point) {
    const body = solid(key, i)
    if (body) g.solid(body, 0xffffff, at, radii, tilt)
    else g.stone(i % 2 ? 0x77614e : 0x93785c, at, radii, tilt)
  }

  function boulder(g: Shapes, key: 'granite' | 'sandstone', i: number, x: number, y: number, s: number, size: number) {
    const body = solid(key, i)
    const at: Point = [x, y + 0.043, -s]
    const radii: Point = [size, 0.62 * size, 0.818 * size]
    const tilt: Point = [0.091, x, 0.37]
    if (body) {
      // Fit after turning. The game's collision radius is along world X,
      // regardless of which face of this asymmetric rock points uphill.
      const turn = new T.Quaternion().setFromEuler(new T.Euler(...tilt))
      g.solid(fitRadii(body.clone().applyQuaternion(turn)), 0xffffff, at, radii)
    } else g.stone(0x77614e, at, radii, tilt)
    rock(
      g,
      i % 2 ? 'scoria' : 'ironstone',
      i,
      [x + size * 0.477, y, -s + 0.082],
      [size * 0.415, size * 0.399, size * 0.44],
      [0, s, 0],
    )
  }

  function log(g: Shapes, i: number, x: number, s: number, radius: number) {
    const a = new T.Vector3(x - radius, ground(land, x - radius, s), -s)
    const b = new T.Vector3(x + radius, ground(land, x + radius, s + 0.293), -s - 0.293)
    const body = solid('log', i)
    if (!body) {
      g.rod(0x68402c, a.setY(a.y + 0.13).toArray(), b.setY(b.y + 0.13).toArray(), 0.163)
      return
    }
    const axis = new T.Vector3().subVectors(b, a)
    const length = axis.length()
    const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), axis.normalize())
    const mid = a.lerp(b, 0.5)
    mid.y += 0.17
    g.solid(body, 0xffffff, mid.toArray(), [length / 2, 0.21, 0.245], rotation)
  }

  function anchor(station: number, material: T.Material) {
    const [x, y, z] = winchEye(land, station)
    const strap = new Shapes()
    if (bank) {
      // A task object remains here even when incidental brush is off.
      const key = habitat.brush === 'local' ? 'plume' : habitat.brush
      const model = bank[key]
      const light = { ev: habitat.canopyEV }
      const bush = new T.Mesh(drylandGeometry(model.detail, light), drylandMaterial(model))
      bush.name = 'Anchor bush'
      bush.position.set(x, y - 0.38, z)
      bush.scale.setScalar(Math.min(1.45 / model.height, 1.95 / model.width))
      bush.castShadow = bush.receiveShadow = true
      bush.userData = { model: key, solid: shadedModel(model.solid, light) }
      root.add(bush)
      strap.ring(0xf28023, [0, -0.18, 0], 0.164, 0.024, [halfPi, 0, 0])
      for (const sign of [-1, 1]) strap.rod(0xf28023, [0.164 * sign, -0.18, 0], [0, 0, 0], 0.022)
    } else {
      strap.disc(0x60554a, [0, 0.035, 0], 0.092, 1.18)
      strap.disc(0xffb325, [0, 0.44, 0], 0.097, 0.19)
      strap.disc(0xdf4b21, [0, 0.6, 0], 0.1, 0.094)
    }
    strap.disc(0xffbb36, [0, 0, 0], 0.103, 0.088)
    strap.mesh('Winch anchor', root, material).position.set(x, y, z)
  }

  function shore(g: Shapes, small: boolean) {
    const count = small ? 13 : 19
    for (let i = 0; i < count; i++) {
      const angle = (tau * i) / count
      const x = (small ? 1 : 2.21) * Math.sin(angle)
      const z = (small ? 1.31 : 1.87) * Math.cos(angle)
      const r = (small ? 0.32 : 0.41) * (1 + 0.065 * Math.sin(i * 2.4))
      rock(
        g,
        Math.cos(i * 2.4) > 0.78 ? 'scoria' : 'granite',
        i,
        [x, 0.15, z],
        [r, r * 0.8, r * 0.9],
        [0, i * 0.7, Math.sin(i) * 0.13],
      )
    }
  }

  function grass(pool: T.Mesh, small: boolean) {
    if (!bank || !habitat.groundCover) return
    const model = bank.rice
    const light = { ev: habitat.groundEV }
    const patch = new T.InstancedMesh(drylandGeometry(model.detail, light), drylandMaterial(model), 15)
    patch.name = 'Spring grass'
    patch.receiveShadow = true
    patch.userData = { model: 'rice', solid: shadedModel(model.solid, light) }
    const plant = new T.Object3D()
    for (let i = 0; i < patch.count; i++) {
      const p = plant.position.set(
        (i - 7) * (small ? 0.22 : 0.35),
        0,
        (small ? -1.6 : -2.18) + 0.21 * Math.cos(i * 2.4),
      )
      p.applyQuaternion(pool.quaternion).add(pool.position)
      p.y = ground(land, p.x, -p.z) - 0.025
      plant.rotation.y = i * 2.4
      plant.scale.setScalar(0.67 + (i % 4) * 0.21)
      plant.updateMatrix()
      patch.setMatrixAt(i, plant.matrix)
    }
    root.add(patch)
  }

  function gemfield(sign: T.Mesh, material: T.Material) {
    const g = new Shapes()
    const stone: Stone[] = ['sandstone', 'granite', 'scoria', 'ironstone', 'granite']
    for (let i = 0; i < 23; i++) {
      const size = 0.38 + (i % 5) * 0.143
      const p = new T.Vector3(Math.sin(i * 2.4) * 4.1, 0, -2.62 + Math.cos(i * 0.6) * 2.731)
      p.applyQuaternion(sign.quaternion).add(sign.position)
      p.y = ground(land, p.x, -p.z) + 0.09 - (i % 4) * 0.051
      rock(g, stone[i % 5], i, p.toArray(), [size, size * 1.29, size], [0.081, i, 0.144])
    }
    g.mesh('Gemfield rocks', root, material)
  }

  return { boulder, log, anchor, shore, grass, gemfield }
}
