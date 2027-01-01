import * as T from 'three'
import { equipment } from './gear'
import { group, Shapes, tau, halfPi } from '../shapes'
import type { StopId } from '../../core/trip'

const iron = 0x22212a
const silver = 0xb9bbb8
const red = 0xd52817

function burner() {
  const g = new Shapes()
  g.disc(silver, [0, 0.029, 0], 0.114, 0.024)
  g.disc(red, [0, 0.101, 0], 0.113, 0.135)
  g.oval(red, [0, 0.165, 0], [0.115, 0.044, 0.115])
  g.block(0xfff4d4, [0, 0.108, 0.112], [0.083, 0.065, 0.004])
  g.block(iron, [0, 0.108, 0.116], [0.047, 0.015, 0.005])
  g.disc(silver, [0, 0.218, 0], 0.041, 0.052)
  g.disc(iron, [0, 0.256, 0], 0.066, 0.029)
  for (let i = 0; i < 3; i++) {
    const a = (i * tau) / 3
    g.rod(silver, [0, 0.224, 0], [Math.cos(a) * 0.136, 0.295, Math.sin(a) * 0.136], 0.012)
  }
  return g
}

function pit() {
  const g = new Shapes()
  g.disc(0x382d29, [0, 0.021, 0], 0.358, 0.039)
  for (let i = 0; i < 11; i++) {
    const a = (i * tau) / 11
    const h = 0.075 + 0.024 * Math.sin(i * 4.1)
    g.stone(i % 2 ? 0x625146 : 0x786357, [0.37 * Math.cos(a), 0.059, 0.37 * Math.sin(a)], [0.094, h, 0.133], [0, -a, i])
  }
  for (const s of [-1, 1]) {
    g.rod(0x48342a, [0.11 * s, 0.094, -0.31], [0.11 * s, 0.094, 0.35], 0.072)
    g.rod(0x302523, [-0.326, 0.226, 0.104 * s], [0.326, 0.226, 0.104 * s], 0.071)
    g.rod(0xa77447, [0.11 * s, 0.094, 0.351], [0.11 * s, 0.094, 0.358], 0.064)
  }
  return g
}

function fire() {
  const g = new Shapes()
  g.disc(0xc9350b, [0, -0.056, 0], 0.246, 0.048)
  for (let i = 0; i < 13; i++) {
    const a = (i * tau) / 13
    const dx = Math.cos(a),
      dz = Math.sin(a)
    const h = (0.165 + 0.145 * Math.sin(a * 2.4) ** 2) * (dx > 0.49 ? 0.45 : 1)
    const base = g.p.length / 3
    for (let j = 0; j < 6; j++) {
      const x = Math.cos((j * tau) / 6),
        z = Math.sin((j * tau) / 6)
      g.point(dx * 0.206 + 0.078 * x, -0.057, dz * 0.206 + 0.078 * z, 0xff4108)
      g.point(dx * 0.239 + 0.054 * x, h * 0.36, dz * 0.239 + 0.054 * z, i % 2 ? 0xffe34b : 0xff9817)
    }
    const tip = g.point(dx * 0.253 - 0.044, h, dz * 0.253, 0xff5911)
    for (let k = 0; k < 6; k++) {
      const p = base + 2 * k,
        next = base + 2 * ((k + 1) % 6)
      g.quad(p, p + 1, next + 1, next)
      g.face(p + 1, tip, next + 1)
    }
  }
  return g
}

// The near hand steadies the folding handle. The far hand holds a spoon.
// These positions follow the two grip targets of kneelAtCamp.
function wireGrip(g: Shapes, r: number, y: number) {
  for (const s of [-1, 1]) {
    g.rod(silver, [0.87 * r, y, 0.454 * r + s * 0.018], [0.254, 0.424, 0.117 + s * 0.018], 0.008)
    g.rod(iron, [0.25, 0.424, 0.117 + s * 0.018], [0.351, 0.454, 0.17 + s * 0.018], 0.013)
  }
  g.rod(iron, [0.351, 0.454, 0.152], [0.351, 0.454, 0.188], 0.013)
}

function pan(deep: boolean) {
  const g = new Shapes()
  const bowl = equipment(deep ? 'pot' : 'pan', [iron, silver]).geometry()
  g.solid(bowl, 0xffffff, [0, 0.291, 0], [1, 1, 1], [0, halfPi - 0.46, 0])
  bowl.dispose()
  if (!deep) wireGrip(g, 0.192, 0.361)
  else g.ring(0xa7a29b, [0, 0.473, 0], 0.147, 0.005, [halfPi, 0, 0])
  return g
}

function coffeePot() {
  const g = new Shapes()
  g.disc(iron, [0, 0.374, 0], 0.113, 0.166)
  g.ring(silver, [0, 0.459, 0], 0.108, 0.006, [halfPi, 0, 0])
  wireGrip(g, 0.113, 0.366)
  return g
}

function mug() {
  const g = new Shapes()
  g.disc(0xa6a299, [0, 0, 0], 0.071, 0.132)
  g.ring(silver, [0, 0.066, 0], 0.068, 0.005, [halfPi, 0, 0])
  g.disc(0x422717, [0, 0.067, 0], 0.062, 0.005)
  g.ring(silver, [0.082, 0, 0], 0.046, 0.008)
  return g
}

// Keep the crown level enough to support the red canister on the pass.
function slab() {
  const g = new Shapes()
  const top = g.point(0, 0.121, 0, 0xac9a89)
  for (let i = 0; i < 10; i++) {
    const a = (i * tau) / 10
    const x = Math.cos(a) * (0.352 + 0.047 * Math.cos(27 * a))
    const z = Math.sin(a) * (0.274 + 0.056 * Math.sin(23 * a))
    const edge = g.point(x, 0.12 + 0.008 * Math.sin(3 * a), z, i % 2 ? 0xc5af91 : 0xac9886)
    g.point(x * 1.26, 0.048 + 0.016 * Math.cos(a * 4), z * 1.19, 0x8a735e)
    g.point(x * 1.24, -0.05, z * 1.34, 0x55453a)
    const next = i === 9 ? 1 : edge + 3
    g.face(top, next, edge)
    g.quad(edge, next, next + 1, edge + 1)
    g.quad(edge + 1, next + 1, next + 2, edge + 2)
  }
  return g
}

function steam() {
  const g = new Shapes()
  for (let i = 0; i <= 8; i++) {
    const t = i / 8
    const x = 0.025 * Math.sin(8 * t) - 0.061 * t * t
    const r = 0.014 * Math.sin(t * Math.PI)
    const p = g.point(x - r, t * 0.239, 0, 0xe4e2dd)
    g.point(x + r, t * 0.239, 0, 0xe4e2dd)
    if (i) g.quad(p - 2, p - 1, p + 1, p)
  }
  return g
}

function spoon() {
  const g = new Shapes()
  g.rod(silver, [-0.211, -0.024, 0.09], [0.07, 0.013, -0.032], 0.011)
  g.oval(silver, [-0.227, -0.023, 0.104], [0.044, 0.013, 0.027], [0, 0.42, 0.23])
  return g
}

function rice() {
  const g = new Shapes()
  g.disc(0xf0c17e, [0, 0.406, 0], 0.177, 0.017)
  for (let i = 0; i < 61; i++) {
    const r = 0.021 * Math.sqrt(i)
    const a = i * 2.4
    g.stone(i % 4 ? 0xffe2a5 : 0xf3c367, [r * Math.cos(a), 0.415, r * Math.sin(a)], [0.027, 0.012, 0.021], [0, a, 0])
  }
  return g
}

function spam() {
  const g = new Shapes()
  // Four slices around the skillet, as seen over the coals at 06:24.
  for (const [x, z, a] of [
    [-0.097, -0.024, -0.41],
    [-0.01, -0.061, -0.36],
    [0.085, -0.025, -0.54],
    [0.002, 0.092, 1.42],
  ]) {
    g.soft(0xe2896e, [x, 0.421, z], [0.079, 0.031, 0.154], 0.015, [0, a, 0])
    for (const i of [-1, 1]) g.stone(0xac4e3b, [x + 0.014 * i, 0.436, z - 0.017 * i], [0.006, 0.003, 0.011])
  }
  return g
}

function stew() {
  const g = new Shapes()
  g.disc(0xa5341a, [0, 0.406, 0], 0.179, 0.015)
  for (let i = 0; i < 28; i++) {
    const r = 0.03 * Math.sqrt(i)
    const a = i * 2.4
    g.stone(
      [0xeb932d, 0x8b3325, 0xe56636][i % 3],
      [r * Math.cos(a), 0.414, r * Math.sin(a)],
      [0.019, 0.014, 0.029],
      [0, a, 0],
    )
  }
  return g
}

export function kitchen(camp: T.Group, mat: T.Material, glow: T.Material, mower?: T.Group) {
  const place = group(camp, 'Camp kitchen', [0.52, 0, 1.11])
  const hearth = group(place, 'Stove and coffee pot')
  const stove = burner().mesh('Canister stove', hearth, mat)
  const stone = slab().mesh('Cooking slab', place, mat)
  const logs = pit().mesh('Charred wood', place, mat)
  const flames = fire().mesh('Wood fire', place, glow)
  flames.position.y = 0.152
  flames.castShadow = flames.receiveShadow = false
  const skillet = pan(false).mesh('Skillet', place, mat)
  const deep = pan(true).mesh('Deep pot', place, mat)
  const pot = coffeePot().mesh('Coffee pot', hearth, mat)
  const cup = mug().mesh('Enamel mug', place, mat)
  const spoonHandle = spoon().mesh('Spoon', place, mat)
  const grains = rice().mesh('Rice', place, mat)
  const slices = spam().mesh('Fried slices', place, mat)
  const beans = stew().mesh('Tinned dinner', place, mat)
  const brew = new Shapes()
  brew.disc(0x462714, [0, 0.46, 0], 0.103, 0.006)
  const coffee = brew.mesh('Coffee', hearth, mat)
  const mist = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  })
  const vapour = [-1, 1].map((side) => {
    const wisp = steam().mesh('Steam', hearth, mist)
    wisp.position.set(0.041 * side, 0.464, 0.024 * side)
    wisp.castShadow = wisp.receiveShadow = false
    return wisp
  })
  return {
    flames,
    update(id: StopId, pitched: boolean, lit: boolean, time: number, morning: boolean, meal: boolean) {
      place.visible = pitched
      logs.visible = id === 'spam' || id === 'frozen'
      stove.visible = !logs.visible
      flames.visible = pitched && lit && logs.visible
      flames.scale.y = 0.95 + 0.133 * Math.sin(time * 13) + 0.088 * Math.sin(time * 8.31)
      flames.rotation.y = Math.sin(time * 5.3) * 0.075
      stone.visible = id === 'glow'
      stove.position.y = stone.visible ? 0.12 : 0
      stove.scale.setScalar(stone.visible ? 0.59 : 1)
      // At breakfast outside Beatty the stove stands on the mower hood.
      // Keep it a child of camp so leaving the site also hides the pot.
      if (morning && id === 'rice' && mower) {
        hearth.position
          .set(-0.047, 0.924, -0.535)
          .applyQuaternion(mower.quaternion)
          .add(mower.position)
          .sub(camp.position)
          .sub(place.position)
        hearth.quaternion.copy(mower.quaternion)
      } else {
        // At the wind camp the loaded pan is already in Michael's hands.
        if (id === 'epoxy' && meal) hearth.position.set(-0.453, 0, -0.335)
        else hearth.position.set(0, 0, 0)
        hearth.quaternion.identity()
      }
      pot.visible = morning
      cup.visible = meal && morning
      cup.position.set(0.225, 0.437 + 0.011 * Math.cos(time * 2), 0.14)
      coffee.visible = meal && morning
      vapour.forEach((wisp, i) => {
        wisp.visible = coffee.visible
        wisp.scale.y = 0.842 + 0.203 * Math.sin(time * 3 + i * 3.4)
        wisp.rotation.z = 0.164 * Math.sin(time * 2.4 + i * 2.1)
      })
      deep.visible = id === 'frozen' || id === 'glow'
      skillet.visible = !morning && !deep.visible
      spoonHandle.visible = !morning || cup.visible
      spoonHandle.position.set(0.324, 0.442 + 0.011 * Math.cos(time * 2), -0.146)
      spoonHandle.rotation.y = Math.sin(time * 2) * 0.14
      grains.visible = meal && !morning && (id === 'rice' || id === 'epoxy')
      grains.position.y = -0.037
      slices.visible = meal && (id === 'spam' || id === 'epoxy')
      slices.position.y = id === 'epoxy' ? -0.014 : -0.056
      beans.visible = meal && !morning && !grains.visible && !slices.visible
      beans.position.y = deep.visible ? 0.042 : -0.038
      beans.scale.setScalar(1)
      if (deep.visible) beans.scale.set(0.744, 1, 0.744)
    },
  }
}
