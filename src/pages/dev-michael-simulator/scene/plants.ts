import * as T from 'three'
import { drylandKeys, type DrylandBank } from '@/lib/trees/dryland'
import { patchVariants } from '@/lib/trees/patches'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import { distantCover, farDrawing, habitat, outerTree, type Habitat, type Instance } from '../core/habitat'
import type { Stage } from './land'

import { drylandMaterial, drylandGeometry, shadedModel } from '@/lib/trees/drylandMeshes'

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

export function paintHabitat(
  root: T.Group,
  stage: Stage,
  bank: DrylandBank,
  choices: Habitat,
  height?: (x: number, s: number) => number,
) {
  const sets = habitat(stage, choices, height)
  const { records, names } = distantCover(stage, sets, (key) => bank[key].height)
  const snow = stage.land === 'summit' ? 0.85 : stage.land === 'creek' ? 0.27 : 0
  const dry = stage.land !== 'creek' && stage.land !== 'river'
  for (const key of drylandKeys) {
    const all = sets[key]
    if (!all?.length) continue
    const model = bank[key]
    const tree = model.kind === 'tree'
    const small = model.kind === 'grass' || model.kind === 'flower'
    const ground = small || model.kind === 'debris' || model.kind === 'rock'
    const fine = key === 'pebbles' || key === 'twigs' || key === 'cones'
    const detail = fine ? 5 : tree ? 31 : small ? 11 : 17
    const max = fine ? 24 : tree ? 156 : small ? 39 : key === 'cliff' ? 253 : model.kind === 'rock' ? 99 : 65
    const light = { snow: !ground ? snow : 0, dry: dry && small, ev: ground ? choices.groundEV : choices.canopyEV }
    const variants = patchVariants(all, model.variants.length, stage.chapter * 911 + model.id)
    for (const [variant, asset] of model.variants.entries()) {
      const plants = all.filter((_, i) => variants[i] === variant)
      if (!plants.length) continue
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
  return drawnTrees(records, (_, i) => ({ species: farDrawing[names[i]] }))
}
