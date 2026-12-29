import type * as T from 'three'
import type { StopId } from '../../core/trip'
import { group, Shapes, halfPi } from '../shapes'
import { equipment } from './gear'

const metal = 0xc2bbb1
const black = 0x27272c
const cream = 0xffefc7

export function waterJug(labelled = true) {
  const g = new Shapes()
  g.disc(0xa2bec7, [0, 0.181, 0], 0.134, 0.293)
  g.oval(0xbdd5dc, [0, 0.319, 0], [0.136, 0.055, 0.136])
  g.disc(0x718993, [0, 0.042, 0], 0.133, 0.038)
  if (labelled) {
    g.disc(0x225246, [0, 0.18, 0], 0.136, 0.137)
    g.disc(0xaa2c17, [0, 0.217, 0], 0.138, 0.041)
  }
  g.disc(cream, [0, 0.374, 0], 0.059, 0.055)
  g.ring(0xd9e0d9, [0.089, 0.32, 0], 0.071, 0.014, [0, -0.15, 0], [0.83, 1, 1])
  return g
}

function tin(spam: boolean) {
  const g = spam ? new Shapes() : equipment('tin', [0xb53218, metal])
  if (spam) {
    g.soft(0x1f4685, [0, 0.092, 0], [0.197, 0.144, 0.131], 0.02)
    g.soft(metal, [0, 0.164, 0], [0.204, 0.015, 0.137], 0.007)
    g.block(0xffd434, [0, 0.114, 0.066], [0.15, 0.034, 0.005])
    g.block(0xf18769, [0, 0.067, 0.066], [0.094, 0.043, 0.006])
  } else {
    g.disc(0xf5ac30, [0, 0.149, 0], 0.072, 0.036)
    g.block(cream, [0, 0.089, 0.069], [0.069, 0.016, 0.007])
    g.disc(0x6f2a1d, [0, 0.094, 0], 0.067, 0.008)
  }
  return g
}

function packet() {
  const g = new Shapes()
  g.block(0xce2b1d, [0, 0.173, 0], [0.19, 0.315, 0.087])
  g.block(0xf4b14d, [0, 0.101, 0.045], [0.19, 0.145, 0.006])
  for (const h of [0.224, 0.272]) g.block(cream, [0, h, 0.045], [0.113, 0.024, 0.007])
  return g
}

function coffeeKit() {
  const g = new Shapes()
  g.disc(black, [0, 0.143, 0], 0.076, 0.252)
  g.disc(metal, [0, 0.239, 0], 0.079, 0.042)
  g.disc(0x484447, [0, 0.289, 0], 0.07, 0.052)
  g.soft(0x945539, [-0.042, 0.177, -0.316], [0.179, 0.317, 0.117], 0.024)
  g.block(cream, [-0.042, 0.167, -0.252], [0.136, 0.132, 0.013])
  g.block(0x387480, [-0.042, 0.18, -0.24], [0.089, 0.058, 0.012])
  g.block(black, [-0.042, 0.309, -0.316], [0.198, 0.036, 0.132])
  return g
}

function boots() {
  const g = new Shapes()
  for (const x of [-0.1, 0.1]) {
    g.soft(black, [x, 0.049, 0], [0.165, 0.06, 0.348], 0.022)
    g.soft(0x664532, [x, 0.133, 0], [0.161, 0.134, 0.331], 0.049)
    g.disc(0x594133, [x, 0.238, -0.073], 0.087, 0.197)
    g.disc(black, [x, 0.335, -0.073], 0.071, 0.009)
    for (const z of [0.05, 0.082, 0.114]) g.block(0xae8e6c, [x, 0.198, z], [0.096, 0.012, 0.011])
  }
  return g
}

function oilBottle() {
  const g = new Shapes()
  g.disc(0xffe8b2, [0, 0.146, 0], 0.068, 0.247)
  g.oval(0xffe8b2, [0, 0.267, 0], [0.068, 0.043, 0.068])
  g.disc(0xf6f5e9, [0, 0.324, 0], 0.042, 0.061)
  return g
}

function repair() {
  const g = new Shapes()
  g.soft(0x363439, [0, 0.084, 0], [0.64, 0.119, 0.346], 0.061)
  for (const y of [0.162, 0.221]) g.disc(metal, [0.114, y, 0], 0.119, 0.026)
  g.disc(0x736e62, [0.114, 0.19, 0], 0.075, 0.055)
  g.disc(black, [0.114, 0.235, 0], 0.027, 0.005)
  g.rod(0xd6bea1, [-0.09, 0.177, 0.097], [-0.202, 0.177, -0.088], 0.034)
  g.rod(0xb3231b, [-0.09, 0.177, 0.097], [-0.065, 0.177, 0.136], 0.037)
  return g
}

function firewood() {
  const g = new Shapes()
  for (let i = 0; i < 5; i++) {
    const x = i < 3 ? 0.149 * (i - 1) : 0.149 * (i - 3.5)
    const y = i < 3 ? 0.095 : 0.229
    const z = Math.sin(17 * i) * 0.053
    g.rod(i % 2 ? 0x724329 : 0x8f5a31, [x, y, z - 0.313], [x, y, z + 0.313], 0.084)
    g.rod(0xd99960, [x, y, z + 0.314], [x, y, z + 0.321], 0.081)
  }
  for (const z of [-0.133, 0.136]) g.ring(0xf2d4a3, [0, 0.156, z], 0.185, 0.012, [0, 0, 0], [1.21, 0.846, 1])
  return g
}

// The snow-camp close-up shows Michael cooking by headlamp. Keep the
// accessory in camp so it disappears with the scene on resuming the ride.
export function headlamp(camp: T.Group, material: T.Material, glow: T.Material, mower?: T.Group) {
  // Each outfit owns a separate skeleton. Hidden heads keep their last pose.
  const riders = mower?.children.flatMap((rider) => {
    const head = rider.getObjectByName('Head')
    return head ? [{ rider, head }] : []
  })
  const strap = new Shapes()
  strap.ring(black, [0, 0.081, 0.008], 0.133, 0.012, [halfPi, 0, 0], [1, 1, 1.42])
  strap.soft(black, [0, 0.076, -0.138], [0.111, 0.069, 0.055], 0.015)
  strap.disc(metal, [0, 0.07, -0.169], 0.036, 0.023, [halfPi, 0, 0])
  const lamp = strap.mesh('Headlamp', camp, material)
  lamp.matrixAutoUpdate = false
  const lens = new Shapes()
  lens.oval(0xfffce8, [0, 0.07, -0.181], [0.031, 0.031, 0.012])
  lens.mesh('Lens', lamp, glow).castShadow = false
  return (id: StopId, dark: boolean) => {
    const head = riders?.find(({ rider }) => rider.visible)?.head
    lamp.visible = dark && (id === 'frozen' || id === 'rice') && !!head
    if (lamp.visible && head) {
      camp.updateWorldMatrix(true, false)
      head.updateWorldMatrix(true, false)
      lamp.matrix.copy(camp.matrixWorld).invert().multiply(head.matrixWorld)
    }
  }
}

export function supplies(parent: T.Group, material: T.Material) {
  const camp = group(parent, 'Trail provisions')
  const prop = (g: Shapes, name: string, x: number, z: number, yaw = 0) => {
    const mesh = g.mesh(name, camp, material)
    mesh.position.set(x, 0, z)
    mesh.rotation.y = yaw
    return mesh
  }
  const jug = prop(waterJug(), 'Water jug', 1.523, 0.297, 0.48)
  const lunch = prop(tin(true), 'Tinned meat', -0.109, 1.412, 0.43)
  const can = prop(tin(false), 'Dinner tin', -0.191, 1.332, 0.33)
  can.position.y = 0.019
  const box = prop(packet(), 'Rice packet', -0.347, 1.163, 0.63)
  const mug = prop(coffeeKit(), 'Coffee and thermos', -0.078, 1.431, 0.16)
  const oil = prop(oilBottle(), 'Frozen cooking oil', -0.413, 1.41)
  const pulley = prop(repair(), 'Pulley and patch kit', -1.56, 1.208, -0.17)
  const pack = prop(equipment('pack', [black, 0x3d4046, metal, 0x17171a]), 'Trail pack', -1.466, 1.262)
  // Lay the pack down on its straps to the left of the vestibule.
  pack.rotation.set(halfPi, 0, 1.214)
  pack.position.y = 0.022
  const wood = prop(firewood(), 'Bundled wood', -0.917, 1.994, 0.85)
  const pair = prop(boots(), 'Boots by the bank', -1.84, 0.608, 0.64)
  return (id: StopId, pitched: boolean, morning: boolean) => {
    camp.visible = pitched
    jug.visible = id === 'rice' || id === 'epoxy' || id === 'chili' || id === 'glow'
    lunch.visible = id === 'spam' || id === 'epoxy'
    box.visible = !morning && (id === 'epoxy' || id === 'rice')
    can.visible = !morning && !lunch.visible && !box.visible
    mug.visible = morning
    pair.visible = id === 'walker'
    oil.visible = id === 'frozen'
    pulley.visible = id === 'epoxy'
    pack.visible = id === 'rice' || id === 'chili' || id === 'glow' || id === 'frozen'
    wood.visible = id === 'glow'
  }
}
