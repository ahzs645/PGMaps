import * as T from 'three'
import { seededRandom } from '@/lib/seededRandom'
import { drylandKeys, type DrylandBank, type DrylandKey, type DrylandModel } from '@/lib/trees/dryland'
import { patchVariants } from '@/lib/trees/patches'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import {
  distantBrush,
  distantCover,
  farDrawing,
  habitat,
  outerTree,
  shrubs,
  snowline,
  type Habitat,
  type Instance,
} from '../core/habitat'
import { ground } from '../core/trail'
import type { Stage } from './land'

import { drylandMaterial, drylandGeometry, shadedModel, type CoverLight } from '@/lib/trees/drylandMeshes'

function transforms(instances: Instance[]) {
  const data = new Float32Array(instances.length * 16)
  const temp = new T.Object3D()
  for (let i = 0; i < instances.length; i++) {
    const { p, size, yaw } = instances[i]
    temp.position.set(...p)
    temp.scale.setScalar(size)
    temp.rotation.y = yaw
    temp.updateMatrix()
    temp.matrix.toArray(data, i * 16)
  }
  return data
}

// Metres from the camera where a bush becomes a low mound of its own colour.
const brushDetail = 48

/** A ragged dome the size of the model, for brush only a few pixels tall.
 * It keeps the average leaf colour and is darker towards the ground. */
function mound(model: DrylandModel, light: CoverLight) {
  const { colors, leaf } = shadedModel(model.solid, light)
  const mean = [0, 0, 0]
  let count = 0
  for (let i = 0; i < leaf.length; i++) {
    if (!leaf[i]) continue
    count++
    for (let c = 0; c < 3; c++) mean[c] += colors[i * 3 + c]
  }
  // Bare stems and the pale ground between them mute a distant bush.
  const own = mean.map((c) => c / Math.max(1, count))
  const grey = 0.27 * own[0] + 0.63 * own[1] + 0.1 * own[2]
  const hazed = [1.24, 1.1, 0.86].map((c, i) => 1.12 * (0.45 * own[i] + 0.55 * grey * c))
  const rng = seededRandom(model.id)
  const sides = 7
  const p: number[] = [],
    n: number[] = [],
    rgb: number[] = [],
    index: number[] = []
  const add = (r: number, y: number, a: number, shade: number) => {
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r
    p.push(x * model.width * 0.45, y * model.height, z * model.width * 0.45)
    const up = 0.55 + y
    const l = Math.hypot(x, up, z)
    n.push(x / l, up / l, z / l)
    for (const c of hazed) rgb.push(c * shade)
  }
  add(0, 0.93, 0, 1.12)
  for (const [r, y, shade] of [
    [0.6, 0.74, 1],
    [1, 0.36, 0.78],
    [0.58, 0, 0.42],
  ])
    for (let i = 0; i < sides; i++)
      add(
        r * (0.74 + 0.45 * rng()),
        y * (0.78 + 0.4 * rng()),
        ((i + 0.6 * rng()) * Math.PI * 2) / sides,
        shade * (0.8 + 0.4 * rng()),
      )
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    index.push(0, 1 + i, 1 + j)
    for (const ring of [1, 1 + sides])
      index.push(ring + i, ring + sides + i, ring + j, ring + j, ring + sides + i, ring + sides + j)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  g.setIndex(index)
  return g
}

// Leaves on the pale scrub and grass have cured by autumn. The sandstone in
// the film is mostly the same grey-tan as the gravel round it.
function weathering(key: DrylandKey, stage: Stage): CoverLight {
  const damp = stage.land === 'creek' || stage.land === 'river'
  if (key === 'rice' || key === 'grama' || key === 'feather')
    return { tone: { rgb: [1.2, 1.04, 0.76], amount: damp ? 0.5 : 0.85 } }
  if (key === 'creosote') return { tone: { rgb: [1.18, 1.05, 0.7], amount: 0.55 } }
  if (key === 'palm') return { tone: { rgb: [0.86, 1.07, 0.6], amount: 0.7 } }
  if (key === 'saltbush') return { tone: { rgb: [1.62, 1.46, 1.17], amount: stage.chapter >= 9 ? 0.86 : 0.6 } }
  if (key === 'sage' || key === 'bitterbrush') return { tone: { rgb: [1.16, 1.09, 0.9], amount: 0.38 } }
  if (key === 'sandstone' || key === 'cliff' || key === 'ironstone' || key === 'scoria')
    return { tone: { rgb: [1.17, 1.03, 0.89], amount: 0.86, whole: true } }
  return {}
}

export function paintHabitat(
  root: T.Group,
  stage: Stage,
  bank: DrylandBank,
  choices: Habitat,
  height?: (x: number, s: number) => number,
) {
  const sets = habitat(stage, choices, height)
  const { records, names } = distantCover(stage, sets, (key) => bank[key].height)
  const outer = distantBrush(stage, choices, height ?? ((x, s) => ground(stage.land, x, s)))
  // Snow lies on the ridge above the climb, then only in the shade on the
  // first bend below the camp.
  const snow = stage.land === 'summit' ? 0.62 : stage.land === 'creek' ? 0.3 : 0
  const snowy = ({ p: [, , z] }: Instance) => snow > 0 && (stage.land === 'summit' ? -z > snowline : -z < 62)
  const exposure = (key: DrylandKey, cold: boolean, floor: boolean): CoverLight => ({
    ...weathering(key, stage),
    snow: cold && !floor ? snow : 0,
    ev: floor ? choices.groundEV : choices.canopyEV,
  })
  for (const key of drylandKeys) {
    const all = sets[key]
    if (!all?.length) continue
    const model = bank[key]
    const tree = model.kind === 'tree'
    const small = model.kind === 'grass' || model.kind === 'flower'
    const floor = small || model.kind === 'debris' || model.kind === 'rock'
    const fine = key === 'pebbles' || key === 'twigs' || key === 'cones'
    const detail = fine ? 5 : tree ? 31 : small ? 11 : model.kind === 'shrub' ? 13 : 17
    const max = fine
      ? 24
      : tree
        ? 156
        : small
          ? 46
          : key === 'cliff'
            ? 253
            : model.kind === 'rock'
              ? 99
              : choices.horizon
                ? brushDetail
                : 65
    const variants = patchVariants(all, model.variants.length, stage.chapter * 911 + model.id)
    for (const [variant, asset] of model.variants.entries()) {
      const group = all.filter((_, i) => variants[i] === variant)
      for (const cold of snow ? [false, true] : [false]) {
        const plants = snow ? group.filter((plant) => snowy(plant) === cold) : group
        if (!plants.length) continue
        const light = exposure(key, cold, floor)
        const packed = transforms(plants)
        const material = drylandMaterial(asset)
        // Send each position to the live host once. Distant trees use the
        // shared stem table and nearby models use their vertex-coloured LOD.
        const near = key in farDrawing ? transforms(plants.filter((t) => !outerTree(stage, t))) : packed
        for (const close of [true, false]) {
          const mesh = new T.InstancedMesh(
            drylandGeometry(close ? asset.detail : asset.simple, light),
            material,
            plants.length,
          )
          mesh.name = model.name + (close ? ' detail' : '')
          mesh.instanceMatrix.array.set(packed)
          mesh.castShadow = close && !small && !fine
          mesh.receiveShadow = true
          mesh.userData = {
            distance: close ? detail : max,
            minimum: close ? 0 : detail,
            model: key,
            variant,
            webOnly: close || !near.length,
            packaged: near,
            solid: !close && asset.cutout ? shadedModel(asset.solid, light) : undefined,
          }
          root.add(mesh)
        }
      }
    }
  }
  if (choices.horizon)
    for (const key of shrubs) {
      const near = sets[key] ?? [],
        far = outer[key] ?? []
      const all = [...far, ...near]
      if (!all.length) continue
      const geometry = mound(bank[key], exposure(key, stage.land === 'summit', false))
      const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
      const mesh = new T.InstancedMesh(geometry, material, all.length)
      mesh.name = 'Far ' + key
      mesh.instanceMatrix.array.set(transforms(all))
      // The live host already draws the near brush from its own models.
      mesh.userData = {
        far: true,
        distance: 340,
        minimum: brushDetail,
        packaged: transforms(far),
        webOnly: !far.length,
      }
      root.add(mesh)
    }
  return drawnTrees(records, (_, i) => ({ species: farDrawing[names[i]] }))
}
