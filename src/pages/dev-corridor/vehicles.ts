/** The vehicles every Corridor picture draws: a survey drone, a crew pickup, an excavator and a mine haul truck. In
 * metres, nose towards +y, standing on z = 0. `solidGeometry` (`lib/three`) turns one for a three.js scene. */
import {
  solidModel,
  type SolidColor,
  type SolidMesh,
  type SolidPoint,
} from '@pgmaps/geo-toolkit/calculations/solid-models'

type Model = ReturnType<typeof solidModel>
const black: SolidColor = [0.13, 0.13, 0.14]
const rubber: SolidColor = [0.17, 0.17, 0.18]
const iron: SolidColor = [0.42, 0.44, 0.47]
const chrome: SolidColor = [0.84, 0.86, 0.89]
const glass: SolidColor = [0.3, 0.42, 0.5]

/** A flat shape in the y–z plane pushed out sideways from `x` by `wide` either side. Points run anticlockwise from +x. */
function slab(model: Model, x: number, wide: number, outline: [y: number, z: number][], color: SolidColor) {
  const at = (side: number) => outline.map(([y, z]): SolidPoint => [x + side * wide, y, z])
  const [left, right] = [at(-1), at(1)]
  // Fans from the first corner, so an outline may bend but every corner has to be in sight of the first.
  model.face(color, ...right)
  model.face(color, ...[...left].reverse())
  outline.forEach((_, i) => {
    const next = (i + 1) % outline.length
    model.face(color, left[i], left[next], right[next], right[i])
  })
}
/** A bar along a chain of points in the y–z plane, its depth changing at each: booms, sticks and tracks. */
function limb(
  model: Model,
  x: number,
  wide: number,
  spine: [y: number, z: number, depth: number][],
  color: SolidColor,
) {
  for (let i = 1; i < spine.length; i++) {
    const [[ay, az, ad], [by, bz, bd]] = [spine[i - 1], spine[i]]
    const long = Math.hypot(by - ay, bz - az) || 1
    const [ny, nz] = [-(bz - az) / long, (by - ay) / long]
    slab(
      model,
      x,
      wide,
      [
        [ay - ny * ad, az - nz * ad],
        [by - ny * bd, bz - nz * bd],
        [by + ny * bd, bz + nz * bd],
        [ay + ny * ad, az + nz * ad],
      ],
      color,
    )
    model.tube([x - wide, by, bz], [x + wide, by, bz], bd, bd, color, 10)
  }
}
function wheel(model: Model, x: number, y: number, radius: number, wide: number, side: number) {
  model.tube([x, y, radius], [x + side * wide, y, radius], radius, radius, rubber, 20)
  model.tube(
    [x + side * wide, y, radius],
    [x + side * (wide + 0.03), y, radius],
    radius * 0.58,
    radius * 0.5,
    chrome,
    12,
  )
}

/** A four-rotor survey drone, 1 m from motor to motor across, with its camera and landing legs. */
export function droneModel(): SolidMesh {
  const model = solidModel()
  const shell: SolidColor = [0.94, 0.95, 0.96]
  const lamp: SolidColor = [1, 0.36, 0.2]
  slab(
    model,
    0,
    0.1,
    [
      [-0.27, -0.03],
      [-0.2, -0.08],
      [0.2, -0.08],
      [0.31, -0.02],
      [0.26, 0.05],
      [0.1, 0.1],
      [-0.22, 0.08],
    ],
    shell,
  )
  slab(
    model,
    0,
    0.125,
    [
      [-0.18, -0.05],
      [0.16, -0.05],
      [0.18, 0.03],
      [-0.18, 0.03],
    ],
    shell,
  )
  model.box([0, -0.07, 0.085], [0.13, 0.24, 0.045], black)
  // The camera hangs under the nose in its yoke.
  model.tube([-0.075, 0.24, -0.11], [0.075, 0.24, -0.11], 0.018, 0.018, iron, 6)
  model.tube([-0.045, 0.24, -0.13], [0.045, 0.24, -0.13], 0.062, 0.062, black, 14)
  model.tube([0, 0.28, -0.135], [0, 0.325, -0.14], 0.04, 0.034, glass, 12)
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      const [mx, my] = [x * 0.4, y * 0.38]
      model.tube([x * 0.09, y * 0.15, 0.01], [mx, my, 0.05], 0.026, 0.02, iron, 8)
      model.tube([mx, my, 0], [mx, my, 0.1], 0.042, 0.036, black, 12)
      model.tube([mx, my, 0.1], [mx, my, 0.125], 0.018, 0.01, chrome, 8)
      // Two blades, each pair turned its own way, and the faint disc they sweep.
      const turn = 35 + (x * y > 0 ? 0 : 70)
      model.box([mx, my, 0.112], [0.46, 0.036, 0.008], black, turn)
      model.tube([mx, my, 0.106], [mx, my, 0.109], 0.235, 0.235, [0.5, 0.58, 0.64], 24)
      model.tube([mx, my, -0.012], [mx, my, 0], 0.02, 0.02, y > 0 ? lamp : [0.3, 0.95, 0.5], 8)
    }
  for (const side of [-1, 1]) {
    for (const y of [-0.12, 0.12]) model.tube([side * 0.09, y, -0.05], [side * 0.19, y, -0.27], 0.012, 0.012, iron, 6)
    model.tube([side * 0.19, -0.22, -0.27], [side * 0.19, 0.22, -0.27], 0.015, 0.015, black, 8)
  }
  return model.mesh()
}

/** A four-door crew pickup 5.6 m long. */
export function pickupModel(): SolidMesh {
  const model = solidModel()
  const paint: SolidColor = [0.95, 0.95, 0.93]
  const trim: SolidColor = [0.24, 0.25, 0.27]
  // Body, bonnet and cab from the side.
  slab(
    model,
    0,
    0.96,
    [
      [-2.75, 0.55],
      [2.6, 0.5],
      [2.76, 0.72],
      [2.7, 1.06],
      [1.5, 1.18],
      [-0.95, 1.18],
      [-2.75, 1.02],
    ],
    paint,
  )
  slab(
    model,
    0,
    0.85,
    [
      [-0.92, 1.18],
      [1.5, 1.18],
      [0.72, 1.84],
      [-0.72, 1.86],
    ],
    paint,
  )
  slab(
    model,
    0,
    0.862,
    [
      [-0.68, 1.24],
      [0.2, 1.24],
      [0.2, 1.74],
      [-0.58, 1.76],
    ],
    glass,
  )
  slab(
    model,
    0,
    0.862,
    [
      [0.3, 1.24],
      [1.26, 1.24],
      [0.7, 1.72],
      [0.3, 1.74],
    ],
    glass,
  )
  model.face(glass, [-0.74, 1.44, 1.24], [0.74, 1.44, 1.24], [0.7, 0.8, 1.79], [-0.7, 0.8, 1.79])
  model.face(glass, [0.72, -0.925, 1.24], [-0.72, -0.925, 1.24], [-0.68, -0.76, 1.76], [0.68, -0.76, 1.76])
  // The bed, with its sides standing over the floor.
  model.box([0, -1.85, 1.04], [1.6, 1.68, 0.03], trim)
  for (const side of [-1, 1]) {
    model.box([side * 0.9, -1.85, 1.02], [0.12, 1.8, 0.36], paint)
    model.box([side * 0.62, 2.72, 0.78], [0.42, 0.08, 0.2], [1, 0.97, 0.82])
    model.box([side * 0.82, -2.76, 0.84], [0.18, 0.06, 0.34], [0.85, 0.15, 0.12])
    model.box([side * 1.06, 1.02, 1.24], [0.2, 0.1, 0.2], trim)
    model.box([side * 0.965, -0.02, 0.5], [0.03, 2.1, 0.09], trim)
    for (const y of [-1.75, 1.72]) wheel(model, side * 0.74, y, 0.42, 0.26, side)
  }
  model.box([0, -2.74, 1.02], [1.9, 0.08, 0.36], paint)
  model.box([0, 2.76, 0.46], [1.84, 0.14, 0.2], trim)
  model.box([0, 2.74, 0.74], [0.76, 0.08, 0.26], black)
  // Beacon on the roof and a rack behind the cab.
  model.box([0, 0, 1.86], [1.1, 0.26, 0.12], [1, 0.6, 0.1])
  model.tube([-0.78, -1.02, 1.95], [0.78, -1.02, 1.95], 0.035, 0.035, trim, 6)
  for (const side of [-1, 1]) model.tube([side * 0.78, -1.02, 1.1], [side * 0.78, -1.02, 1.95], 0.035, 0.035, trim, 6)
  return model.mesh()
}

/** How far ahead of its middle the excavator's bucket meets the ground, metres. */
export const bucketReach = 6.6
/** A 20 t tracked excavator, its bucket on the ground in front. */
export function excavatorModel(): SolidMesh {
  const model = solidModel()
  const paint: SolidColor = [1, 0.72, 0.12]
  const shade: SolidColor = [0.86, 0.58, 0.08]
  for (const side of [-1, 1]) {
    // A closed track round its wheels, with the shoes standing proud of it.
    slab(
      model,
      side * 1.2,
      0.29,
      [
        [-1.72, 0],
        [1.72, 0],
        [2.12, 0.3],
        [2.12, 0.62],
        [1.72, 0.92],
        [-1.72, 0.92],
        [-2.12, 0.62],
        [-2.12, 0.3],
      ],
      rubber,
    )
    for (let y = -1.6; y <= 1.61; y += 0.4)
      for (const z of [-0.02, 0.9]) model.box([side * 1.2, y, z], [0.64, 0.1, 0.05], black)
    slab(
      model,
      side * 1.2,
      0.3,
      [
        [-1.5, 0.22],
        [1.5, 0.22],
        [1.5, 0.66],
        [-1.5, 0.66],
      ],
      iron,
    )
    for (const y of [-1.65, 1.65]) model.tube([side * 0.88, y, 0.46], [side * 1.52, y, 0.46], 0.36, 0.36, iron, 16)
    for (const y of [-0.9, -0.3, 0.3, 0.9])
      model.tube([side * 0.89, y, 0.26], [side * 1.51, y, 0.26], 0.16, 0.16, chrome, 10)
  }
  model.box([0, 0, 0.42], [1.9, 1.8, 0.42], iron)
  model.tube([0, 0, 0.84], [0, 0, 1.06], 0.78, 0.78, black, 24)
  // The house: deck, engine cover, and the counterweight curved behind it.
  model.box([0, -0.35, 1.06], [2.6, 3.3, 0.16], black)
  slab(
    model,
    0.35,
    0.92,
    [
      [-1.7, 1.22],
      [0.55, 1.22],
      [0.55, 1.62],
      [0.1, 2.02],
      [-1.7, 2.12],
    ],
    paint,
  )
  slab(
    model,
    0,
    1.3,
    [
      [-2.15, 1.12],
      [-1.62, 1.12],
      [-1.62, 2.16],
      [-2.05, 2.1],
      [-2.42, 1.85],
      [-2.48, 1.4],
    ],
    shade,
  )
  for (const y of [-1.35, -1.05, -0.75]) model.box([1.28, y, 1.4], [0.03, 0.16, 0.5], black)
  model.tube([0.75, -1.25, 2.1], [0.75, -1.25, 2.5], 0.07, 0.06, iron, 8)
  // The cab: a frame round glass, on the left.
  slab(
    model,
    -0.82,
    0.44,
    [
      [-0.55, 1.22],
      [1.22, 1.22],
      [1.3, 1.75],
      [1.02, 2.86],
      [-0.55, 2.86],
    ],
    paint,
  )
  slab(
    model,
    -0.82,
    0.455,
    [
      [-0.38, 1.85],
      [1.14, 1.85],
      [0.92, 2.72],
      [-0.38, 2.72],
    ],
    glass,
  )
  model.face(glass, [-1.2, 1.245, 1.35], [-0.44, 1.245, 1.35], [-0.44, 1.31, 1.76], [-1.2, 1.31, 1.76])
  model.face(glass, [-1.2, 1.31, 1.8], [-0.44, 1.31, 1.8], [-0.44, 1.06, 2.76], [-1.2, 1.06, 2.76])
  model.box([-0.82, 0.24, 2.86], [1, 1.72, 0.09], shade)
  for (const x of [-1.15, -0.5]) model.box([x, 1.02, 2.94], [0.16, 0.08, 0.1], [1, 0.97, 0.8])
  // Boom, stick and the rams that move them.
  const arm = 0.28
  limb(
    model,
    arm,
    0.2,
    [
      [0.72, 1.62, 0.2],
      [1.9, 3.35, 0.34],
      [3.1, 4.25, 0.32],
      [4.7, 4.42, 0.18],
    ],
    paint,
  )
  limb(
    model,
    arm,
    0.17,
    [
      [4.18, 4.98, 0.12],
      [4.7, 4.42, 0.27],
      [6.1, 1.72, 0.14],
    ],
    paint,
  )
  for (const side of [-1, 1]) {
    model.tube([arm + side * 0.32, 1.3, 1.45], [arm + side * 0.32, 2.1, 2.7], 0.1, 0.1, black, 10)
    model.tube([arm + side * 0.32, 2.1, 2.7], [arm + side * 0.32, 2.5, 3.5], 0.055, 0.055, chrome, 8)
  }
  model.tube([arm, 2.45, 4.32], [arm, 3.5, 4.88], 0.1, 0.1, black, 10)
  model.tube([arm, 3.5, 4.88], [arm, 4.18, 4.98], 0.055, 0.055, chrome, 8)
  model.tube([arm, 4.95, 4.55], [arm, 5.75, 3.05], 0.085, 0.085, black, 10)
  model.tube([arm, 5.75, 3.05], [arm, 6.3, 2.05], 0.05, 0.05, chrome, 8)
  // The bucket, curled in with its teeth on the ground.
  slab(
    model,
    arm,
    0.55,
    [
      [5.92, 1.74],
      [6.32, 1.92],
      [6.92, 1.36],
      [6.98, 0.72],
      [6.62, 0.16],
      [6.3, 0.1],
      [6.0, 0.62],
    ],
    iron,
  )
  for (const x of [-0.46, -0.23, 0, 0.23, 0.46])
    slab(
      model,
      arm + x,
      0.045,
      [
        [6.28, 0.18],
        [6.6, 0.2],
        [6.18, -0.1],
      ],
      chrome,
    )
  return model.mesh()
}

/** Where the haul truck's body turns to tip its load: behind the middle, metres up. */
export const tipHinge = { y: -4.1, z: 2.9 }
/** A 13 m rigid mine truck of no particular make, in the three parts that move: the truck, its body and the load. */
export function haulTruckModel(): Record<'chassis' | 'body' | 'load', SolidMesh> {
  const paint: SolidColor = [1, 0.72, 0.12]
  const shade: SolidColor = [0.86, 0.58, 0.08]
  const chassis = solidModel()
  chassis.box([0, -0.6, 1.5], [2.3, 10.4, 0.9], iron)
  chassis.tube([-2.6, -2.7, 1.75], [2.6, -2.7, 1.75], 0.55, 0.55, black, 10)
  for (const side of [-1, 1]) {
    wheel(chassis, side * 2.15, 3.5, 1.75, 1.15, side)
    // Two tyres to a side at the back.
    wheel(chassis, side * 1.15, -2.7, 1.75, 1.05, side)
    wheel(chassis, side * 2.35, -2.7, 1.75, 1.05, side)
    // The deck over the front wheel, its rail, and the stairs down the bumper.
    chassis.box([side * 2.35, 4.1, 3.75], [2.3, 3.8, 0.2], shade)
    for (const y of [2.4, 4.2, 5.9]) chassis.tube([side * 3.4, y, 3.95], [side * 3.4, y, 4.9], 0.05, 0.05, chrome, 5)
    chassis.tube([side * 3.4, 2.4, 4.9], [side * 3.4, 5.9, 4.9], 0.05, 0.05, chrome, 5)
    chassis.tube([side * 1.9, 6.35, 1.2], [side * 1.9, 6.05, 3.8], 0.09, 0.09, chrome, 5)
    chassis.box([side * 2.6, 6.02, 2.55], [0.6, 0.12, 0.42], [1, 0.96, 0.8])
  }
  slab(
    chassis,
    0,
    1.25,
    [
      [1.7, 1.9],
      [5.9, 1.9],
      [5.9, 3.85],
      [1.7, 3.95],
    ],
    paint,
  )
  chassis.box([0, 5.96, 2.05], [2.1, 0.12, 1.65], black)
  chassis.box([0, 6.1, 1.15], [6.3, 0.5, 0.75], paint)
  // The cab stands on the left of the deck.
  chassis.box([-1.9, 3.7, 3.95], [1.9, 2.1, 0.75], paint)
  chassis.box([-1.9, 3.7, 4.7], [1.8, 2, 0.85], glass)
  chassis.box([-1.9, 3.7, 5.55], [2, 2.25, 0.16], paint)

  const body = solidModel()
  const [floor, wall, roof]: [y: number, z: number][][] = [
    [
      [-6.7, 3.75],
      [0.7, 2.75],
      [0.9, 3],
      [-6.7, 4],
    ],
    [
      [0.7, 2.75],
      [0.95, 2.75],
      [2.1, 5.95],
      [1.8, 5.95],
    ],
    [
      [1.8, 5.75],
      [6.1, 6.15],
      [6.1, 6.35],
      [1.8, 5.98],
    ],
  ]
  slab(body, 0, 3.4, floor, shade)
  slab(body, 0, 3.4, wall, paint)
  slab(body, 0, 3.4, roof, paint)
  for (const side of [-1, 1]) {
    slab(
      body,
      side * 3.4,
      0.12,
      [
        [-6.7, 3.75],
        [0.75, 2.75],
        [1.95, 5.95],
        [-5.6, 5.55],
      ],
      paint,
    )
    for (const y of [-5.2, -3.4, -1.6, 0.1]) body.box([side * 3.6, y, 3.6 - y * 0.12], [0.2, 0.3, 1.85], shade)
  }

  const load = solidModel()
  for (const [wide, top] of [
    [3.2, 5.35],
    [2.2, 6.1],
    [1.1, 6.6],
  ])
    slab(
      load,
      0,
      wide,
      [
        [-6, 4],
        [0.85, 3.1],
        [1.6, 5.2],
        [-0.7, top],
        [-3.6, top - 0.1],
        [-5.7, 5],
      ],
      [0.42, 0.37, 0.33],
    )
  return { chassis: chassis.mesh(), body: body.mesh(), load: load.mesh() }
}
