/**
 * Mechanical stops. Distances in metres, doors face local +Z. The truck and
 * rider remain separate so both visits to the forecourt use the same set.
 */
import * as T from 'three'
import { letters, paint, plaque, streetLamp, windowPane } from './buildings'
import { group, halfPi, Shapes, type Point } from './shapes'

const white = 0xfff9ed,
  steel = 0xb4aea4,
  iron = 0x545256,
  black = 0x272629
const yellow = 0xf3bd38,
  orange = 0xdf591d,
  blue = 0x164687,
  navy = 0x153255
const front: Point = [halfPi, 0, 0]
const sides = [-1, 1]

// The illuminated price board visible at 04:49. Prices are the ones on
// the sign in the footage and have no bearing on in-game fuel costs.
function priceBoard(g: Shapes, x: number, z: number) {
  const face = z + 0.215
  g.block(iron, [x, 3.356, z], [2.939, 6.462, 0.36])
  g.block(steel, [x, 3.34, z], [2.78, 6.423, 0.406])
  paint(g, navy, x, 6.103, face, 2.681, 0.792)
  letters(g, 'PACIFIC', x, 6.275, face + 0.017, 0.28, white)
  letters(g, 'GASOLINE', x, 5.931, face + 0.017, 0.278, white)
  paint(g, white, x, 5.452, face, 2.68, 0.46)
  letters(g, 'U-HAUL', x, 5.486, face + 0.017, 0.262, black)
  paint(g, orange, x, 5.258, face + 0.017, 1.662, 0.066)
  paint(g, blue, x, 4.844, face, 2.68, 0.553)
  letters(g, 'FOOD MART', x, 4.844, face + 0.017, 0.255, white)
  paint(g, navy, x, 3.803, face, 2.68, 1.345)
  for (const [fuel, price, y] of [
    ['REGULAR', '348', 4.164],
    ['DIESEL', '337', 3.629],
  ] as const) {
    paint(g, fuel === 'DIESEL' ? 0x16745f : blue, x - 0.695, y, face + 0.02, 1.219, 0.403)
    letters(g, fuel, x - 0.695, y, face + 0.034, 0.155, white)
    letters(g, price, x + 0.486, y, face + 0.034, 0.373, white)
    paint(g, white, x + 0.273, y - 0.174, face + 0.034, 0.04, 0.04)
    letters(g, '9', x + 1.143, y + 0.115, face + 0.034, 0.152, white)
    paint(g, white, x + 1.143, y, face + 0.034, 0.144, 0.025)
    letters(g, '10', x + 1.143, y - 0.099, face + 0.034, 0.086, white)
  }
  paint(g, white, x, 2.739, face, 2.68, 0.623)
  letters(g, 'ATM CARDS', x, 2.865, face + 0.02, 0.184, black)
  letters(g, 'SAME AS CASH', x, 2.604, face + 0.02, 0.165, black)
  paint(g, navy, x, 2.007, face, 2.68, 0.632)
  for (let i = 0; i < 4; i++) paint(g, 0x6484aa, x - 0.978 + i * 0.652, 2.007, face + 0.017, 0.586, 0.495)
  paint(g, black, x, 1.389, face, 2.68, 0.421)
  letters(g, 'WINDSHIELD REPAIR', x, 1.389, face + 0.017, 0.139, white)
  for (const side of sides) {
    g.block(0x898683, [x + side * 1.442, 3.36, z], [0.087, 6.47, 0.473])
    g.disc(0x979ba2, [x + side * 0.94, 0.59, z + 0.546], 0.105, 0.96)
  }
}

function fuelPump(g: Shapes, x: number, z: number, number: string) {
  g.block(0xd1c4ad, [x, 0.211, z - 0.22], [2.354, 0.212, 2.28])
  g.block(0xd8d4c6, [x, 2.196, z - 0.801], [0.519, 3.985, 0.473])
  g.block(0x4e5358, [x, 0.479, z], [1.076, 0.393, 0.529])
  g.block(white, [x, 1.287, z], [1.026, 1.795, 0.476])
  g.block(blue, [x, 0.791, z], [1.037, 0.635, 0.495])
  paint(g, black, x, 1.567, z + 0.258, 0.915, 0.885)
  paint(g, 0x91aeac, x, 1.758, z + 0.269, 0.58, 0.289)
  paint(g, 0xc0c6bc, x, 1.411, z + 0.271, 0.442, 0.205)
  for (let i = 0; i < 3; i++) paint(g, yellow, x - 0.251 + 0.251 * i, 1.221, z + 0.277, 0.177, 0.09)
  plaque(g, number, x, 2.39, z, 0.561, 0.443, navy)
  for (const side of sides) {
    const rope: Point[] = [
      [x + side * 0.45, 2.086, z],
      [x + side * 0.655, 2.033, z],
      [x + side * 0.819, 1.752, z],
      [x + side * 0.923, 0.778, z + 0.071],
      [x + side * 0.829, 0.473, z + 0.17],
      [x + side * 0.69, 0.471, z + 0.237],
      [x + side * 0.587, 0.68, z + 0.282],
      [x + side * 0.539, 1.24, z + 0.294],
    ]
    for (let j = 1; j < rope.length; j++) g.rod(black, rope[j - 1], rope[j], 0.031)
    g.block(
      side === 1 ? 0x218769 : black,
      [x + side * 0.525, 1.323, z + 0.287],
      [0.109, 0.285, 0.135],
      [0, 0, -side * 0.155],
    )
    g.rod(iron, [x + side * 0.549, 1.413, z + 0.286], [x + side * 0.387, 1.519, z + 0.19], 0.028)
    const dx = x + side * 1.001
    for (const end of [-0.89, 0.561]) g.rod(steel, [dx, 0.303, z + end], [dx, 0.791, z + end], 0.054)
    g.rod(steel, [dx, 0.791, z - 0.89], [dx, 0.791, z + 0.561], 0.055)
  }
}

export function pacificGasoline(g: Shapes) {
  g.block(0x90897f, [0, -0.538, -1.62], [18.3, 1.342, 10.64])
  g.block(0xd7c8b5, [-3.448, 0.184, -3.374], [10.596, 0.165, 2.49])
  for (let i = 0; i < 4; i++) g.block(white, [-8.44 + 2.68 * i, 0.146, -0.415], [0.085, 0.018, 3.353])
  for (const x of [-7.104, -4.43, 0.931]) g.block(0xe0d4c1, [x, 0.202, -1.716], [1.48, 0.138, 0.159])
  // Stucco market, dark windows, rental counter and the two tile caps.
  g.block(0xe7cda5, [-3.45, 1.964, -5.459], [10.36, 3.723, 2.822])
  g.block(0x99472e, [-3.45, 3.783, -5.46], [10.74, 0.237, 2.926])
  g.block(0xb1633c, [-3.45, 3.044, -3.688], [10.712, 0.168, 1.067], [0.205, 0, 0])
  for (let i = 0; i < 38; i++)
    g.block(0xc97d54, [-8.688 + i * 0.283, 3.121, -3.688], [0.074, 0.065, 1.137], [0.205, 0, 0])
  for (const x of [-7.87, 1.09]) {
    g.block(0xe9d0ac, [x, 2.347, -5.273], [1.479, 4.394, 2.619])
    const cap = new T.ConeGeometry(1, 0.592, 4, 1, false, Math.PI * 0.25)
    g.solid(cap, 0x963f2e, [x, 4.821, -5.257], [1.32, 1, 2.21])
    cap.dispose()
  }
  for (const x of [-8.43, -6.997, -4.468, -0.491, 1.596]) g.block(0xf0dbbc, [x, 1.574, -3.394], [0.267, 2.866, 0.293])
  for (const x of [-5.74, -1.747]) windowPane(g, x, 1.629, -3.979, 2.138, 1.843)
  windowPane(g, -3.749, 1.524, -3.93, 1.213, 2.389, iron)
  for (const x of [-3.879, -3.619]) g.block(steel, [x, 1.374, -3.676], [0.036, 0.373, 0.121])
  plaque(g, 'U-HAUL', -5.65, 3.591, -3.792, 3.219, 0.812, white, black)
  paint(g, orange, -5.65, 3.248, -3.68, 3.226, 0.132)
  plaque(g, 'FOOD MART', -2.062, 3.591, -3.792, 3.651, 0.779, blue)
  // A walk-up counter below the rental hatch. Keep the centre clear for
  // the sliding doors and the island to their right.
  plaque(g, 'RENTALS', -5.74, 2.226, -3.719, 1.806, 0.43, orange)
  g.block(iron, [-5.74, 0.729, -3.54], [2.059, 0.952, 0.461])
  g.block(steel, [-5.74, 1.224, -3.468], [2.25, 0.11, 0.67])
  g.block(white, [-5.74, 0.734, -3.299], [1.958, 0.722, 0.042])
  g.block(orange, [-5.74, 0.474, -3.269], [1.969, 0.159, 0.041])
  letters(g, 'U-HAUL', -5.74, 0.854, -3.243, 0.296, black)
  g.block(black, [-5.181, 1.401, -3.335], [0.279, 0.214, 0.181], [-0.37, 0, 0])
  g.block(white, [-6.265, 1.31, -3.494], [0.38, 0.074, 0.25], [0, -0.29, 0])
  streetLamp(g, -8.724, 1.029)
  priceBoard(g, -7.011, 2.53)
  for (const [x, n] of [
    [-2.474, '1'],
    [2.445, '2'],
    [7.37, '3'],
  ] as const)
    fuelPump(g, x, 0.738, n)
  g.block(0xe4ded1, [2.445, 4.165, 0.325], [13.35, 0.325, 6.215])
  g.block(0x569acc, [2.445, 4.378, 0.325], [13.41, 0.39, 6.27])
  g.block(white, [2.445, 4.611, 0.325], [13.471, 0.084, 6.312])
  for (const x of [-2.474, 2.445, 7.37]) {
    g.block(0xc4bfb8, [x, 3.951, 0.325], [0.259, 0.184, 6.173])
    for (const z of [-1.29, 1.684]) g.block(0xffedc4, [x, 3.828, z], [0.757, 0.079, 0.423])
  }
  letters(g, "12'", -3.682, 4.37, 3.477, 0.193, white)
  letters(g, 'PACIFIC GASOLINE', 2.445, 4.37, 3.477, 0.296, white)
}

// A parts bench repeated at Carson and in the final garage, with hanging
// spanners, steel jaws, a chain loop and a sprocket above the drawers.
function partsBench(g: Shapes, x: number, z: number, base: number) {
  g.block(0x795136, [x, base + 1.736, z - 0.275], [2.536, 1.312, 0.087])
  g.block(0xc38e57, [x, base + 1.047, z], [2.618, 0.127, 0.739])
  for (const side of sides) g.block(iron, [x + side * 1.18, base + 0.548, z], [0.104, 0.989, 0.562])
  for (let i = 0; i < 5; i++) {
    const u = x - 1.015 + i * 0.187,
      y = base + 2.102
    paint(g, steel, u, y - 0.196, z - 0.186, 0.046, 0.291 + i * 0.071)
    const t = y - 0.196 + (0.291 + i * 0.071) / 2
    for (const side of sides) paint(g, steel, u + side * 0.031, t + 0.013, z - 0.185, 0.034, 0.096, -side * 0.57)
  }
  const pin: Point = [x + 0.701, base + 1.743, z - 0.161]
  g.ring(black, pin, 0.362, 0.031)
  g.disc(steel, pin, 0.254, 0.083, front)
  g.disc(iron, [pin[0], pin[1], z - 0.113], 0.166, 0.036, front)
  g.disc(steel, [pin[0], pin[1], z - 0.079], 0.064, 0.046, front)
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    g.block(
      steel,
      [pin[0] + 0.248 * Math.cos(a), pin[1] + 0.248 * Math.sin(a), pin[2]],
      [0.062, 0.081, 0.061],
      [0, 0, a],
    )
  }
  g.block(0x366389, [x - 0.772, base + 1.211, z + 0.198], [0.443, 0.21, 0.342])
  for (const dx of [-0.169, 0.114]) g.block(iron, [x - 0.772 + dx, base + 1.335, z + 0.205], [0.138, 0.117, 0.282])
  g.block(iron, [x, base + 2.403, z - 0.044], [2.597, 0.142, 0.603])
  g.block(new T.Color(3, 2.55, 1.8), [x, base + 2.321, z + 0.233], [2.265, 0.072, 0.096])
}

function shelves(g: Shapes, x: number, z: number) {
  for (const dx of [-1.214, 1.214])
    for (const dz of [-0.386, 0.386]) g.block(iron, [x + dx, 1.273, z + dz], [0.07, 2.546, 0.073])
  for (let i = 0; i < 4; i++) {
    const y = 0.196 + 0.612 * i
    g.block(0x89868b, [x, y, z], [2.486, 0.083, 0.835])
    if (i === 2) {
      for (const dx of [-0.536, 0.286]) {
        g.disc(black, [x + dx, y + 0.304, z - 0.063], 0.264, 0.389, front)
        g.disc(steel, [x + dx, y + 0.304, z + 0.14], 0.156, 0.043, front)
        g.disc(iron, [x + dx, y + 0.304, z + 0.164], 0.067, 0.04, front)
      }
    } else {
      for (let j = 0; j < 3; j++) {
        const dx = x - 0.771 + j * 0.766
        const h = 0.326 + ((i + j) % 3) * 0.077
        const c = [0x415261, 0x6e777b, 0xb68850, 0x8b8663, 0x9e764d, 0xcda975][i + j]
        g.block(c, [dx, y + 0.04 + h / 2, z], [0.71, h, 0.675])
        g.block(c, [dx, y + 0.04 + h, z], [0.746, 0.058, 0.726])
        paint(g, 0xe9d8b9, dx - 0.12, y + 0.061 + h / 2, z + 0.345, 0.214, 0.117)
      }
    }
  }
}

// The reverse shot at 40:36 shows the courtyard, a two-storey house
// across the drive, a post-supported awning, refuse bins and a side gate.
function courtyard(g: Shapes) {
  // Build the house facing the garage. All window details use the same
  // painted panes as the general store and the trailer office.
  const house = new Shapes()
  house.block(0x596569, [0, 2.897, -0.706], [13.946, 5.795, 1.483])
  house.block(0x373a3d, [0, 5.884, -0.729], [14.64, 0.159, 2.431])
  for (const x of [-5.42, -2.898, 0.331, 3.099, 5.682]) {
    windowPane(house, x, 4.238, 0.046, 1.346, 1.618)
    if (Math.abs(x) > 0.5) windowPane(house, x, 1.512, 0.046, 1.53, 1.49)
  }
  windowPane(house, 0.33, 1.218, 0.049, 1.363, 2.263)
  house.block(0xe6deca, [0, 2.906, 1.039], [14.112, 0.235, 2.184])
  for (const x of [-6.674, -3.446, 1.818, 6.594]) {
    house.block(0xede6d6, [x, 1.445, 1.791], [0.136, 2.858, 0.157])
    for (const side of sides)
      house.block(0xe2d9c7, [x + side * 0.24, 2.532, 1.789], [0.098, 0.761, 0.106], [0, 0, -side * 0.759])
  }
  const geo = house.geometry()
  g.solid(geo, 0xffffff, [0, 0, 7.689], [1, 1, 1], [0, Math.PI, 0])
  geo.dispose()
  // The basketball post rises just in front of the awning.
  g.block(black, [-2.38, 1.683, 5.341], [0.092, 3.367, 0.09])
  g.block(iron, [-2.38, 3.642, 5.149], [1.183, 0.774, 0.094])
  g.block(steel, [-2.38, 3.642, 5.094], [1.094, 0.685, 0.039])
  g.ring(orange, [-2.38, 3.452, 4.819], 0.228, 0.024, front)
  g.block(orange, [-2.38, 3.452, 5.041], [0.145, 0.058, 0.097])
  for (const side of sides) {
    const x = 7.003 * side
    g.block(0xb9a38a, [x, 1.231, 0.084], [0.163, 2.464, 15.881])
    for (let i = 0; i < 9; i++) g.block(0x86694b, [x, 1.254, -7.721 + 1.967 * i], [0.237, 2.521, 0.183])
    g.block(0x968066, [x, 2.437, 0.084], [0.27, 0.155, 15.89])
  }
  g.block(0xb9a48b, [0, 1.173, -7.83], [13.916, 2.349, 0.126])
  for (const x of [5.478, 6.266]) {
    g.block(x > 6 ? 0x234e84 : 0x205b47, [x, 0.57, 4.961], [0.617, 1.05, 0.591])
    g.block(black, [x, 1.093, 4.961], [0.695, 0.096, 0.637])
  }
}

// Ground contact in the two renderers without a real-time shadow pass.
// Separate the contact patch from the slab so it can follow the test roll.
function apronShadow(parent: T.Group) {
  const g = new Shapes()
  const area = new T.RingGeometry(0.628, 1, 24)
  const p = area.attributes.position
  const c = new T.Color()
  const colors = []
  for (let i = 0; i < p.count; i++) {
    const outer = Math.hypot(p.getX(i), p.getY(i)) > 0.8
    colors.push(...c.set(outer ? 0xa29988 : 0x625747).toArray())
  }
  area.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const angle: Point = [-halfPi, 0, 0]
  g.solid(area, 0xffffff, [0, 0.009, 0], [1.339, 0.786, 1], angle)
  area.dispose()
  const inner = new T.CircleGeometry(1, 24)
  g.solid(inner, 0x625747, [0, 0.009, 0], [0.841, 0.494, 1], angle)
  inner.dispose()
  const patch = g.mesh('Apron shadow', parent, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
  patch.castShadow = false
  return patch
}

/** The open single bay at 40:48. The mower parks on the apron at (0,0,0).
 * All light strips and warm work surfaces are baked for the ski renderer. */
export function epilogueGarage(parent: T.Group) {
  const garage = group(parent, 'Epilogue garage')
  const g = new Shapes()
  courtyard(g)
  g.block(0xa29988, [0, -0.112, 0.293], [21, 0.224, 18])
  for (const x of [-6.84, -2.293, 2.293, 6.84]) g.block(0x736d63, [x, 0.002, 3.916], [0.025, 0.004, 10.33])
  for (const z of [-1.099, 3.17, 7.83]) g.block(0x736d63, [0, 0.002, z], [20.92, 0.004, 0.024])
  // Darker, worn areas of concrete either side of the mower.
  const spot = new T.CircleGeometry(1, 9)
  for (const [x, z, r] of [
    [-2.543, 1.48, 0.76],
    [1.54, 0.89, 0.681],
    [3.097, 2.021, 0.977],
    [-1.547, -0.276, 0.394],
    [0.257, 2.796, 0.221],
  ]) {
    for (let i = 0; i < 5; i++)
      g.solid(
        spot,
        0x918572,
        [x + 0.299 * Math.sin(i * 4), 0.005 + i * 0.0004, z + 0.272 * Math.cos(i * 3.24)],
        [r * (1 - i * 0.18), r * 0.309, 1],
        [-halfPi, 0, i * 0.33],
      )
  }
  spot.dispose()
  // Three enclosing walls and an open front. The header sits above the
  // camera in a low chase view and hides the rails from the street.
  g.block(0x39322e, [0, 1.612, -6.069], [7.569, 3.223, 0.211])
  g.block(0x645c54, [0, 0.023, -3.681], [7.419, 0.051, 4.818])
  for (const side of sides) {
    g.block(0x6a6054, [side * 3.688, 1.596, -3.593], [0.21, 3.192, 4.93])
    g.block(0xe1dacf, [side * 3.131, 1.595, -1.281], [1.312, 3.19, 0.249])
    g.block(steel, [side * 2.484, 1.352, -1.393], [0.092, 2.702, 0.204])
    g.block(iron, [side * 2.461, 2.667, -3.712], [0.121, 0.124, 4.619])
  }
  g.block(0xe1dacf, [0, 2.937, -1.28], [5.146, 0.553, 0.246])
  g.block(white, [0, 2.598, -1.432], [4.956, 0.113, 0.113])
  g.block(0x978f86, [0, 3.236, -3.586], [7.825, 0.174, 5.719])
  g.block(white, [0, 3.279, -0.726], [7.956, 0.192, 0.142])
  for (let i = 0; i < 12; i++) g.block(0xc6b9a6, [-3.578 + i * 0.649, 3.117, -1.315], [0.093, 0.165, 1.06])
  for (const z of [-2.03, -4.86]) {
    g.block(iron, [0, 2.964, z], [3.702, 0.107, 0.34])
    for (const dz of [-0.086, 0.086]) g.block(new T.Color(2.4, 2.29, 1.93), [0, 2.902, z + dz], [3.446, 0.068, 0.069])
  }
  shelves(g, 1.92, -4.421)
  partsBench(g, -1.929, -3.968, 0.051)
  // Oil bottles, socket tray and spray cans on a wall shelf.
  g.block(iron, [-1.278, 1.822, -5.658], [3.97, 0.082, 0.527])
  for (let i = 0; i < 7; i++) {
    const x = -3.006 + i * 0.312
    g.disc(i % 2 ? orange : blue, [x, 2.042, -5.591], 0.094, 0.349)
    g.disc(steel, [x, 2.221, -5.591], 0.061, 0.055)
  }
  g.block(0x503325, [-1.545, 1.215, -3.818], [0.513, 0.113, 0.303])
  for (let i = 0; i < 5; i++) g.disc(steel, [-1.72 + i * 0.085, 1.314, -3.769], 0.032, 0.082 + 0.014 * i)
  for (const x of [0.247, 0.57]) {
    g.block(0xae4e20, [x, 0.337, -3.537], [0.293, 0.572, 0.335])
    g.disc(iron, [x, 0.677, -3.537], 0.082, 0.112)
    paint(g, white, x, 0.372, -3.361, 0.168, 0.16)
  }
  // Tool chest, air tank and coiled air hose at the jamb.
  g.block(0x393f47, [-1.977, 0.526, -1.997], [0.813, 0.963, 0.718])
  for (let i = 0; i < 4; i++) {
    const y = 0.259 + 0.196 * i
    g.block(0x737980, [-1.977, y, -1.624], [0.766, 0.17, 0.059])
    paint(g, black, -1.977, y + 0.04, -1.59, 0.568, 0.028)
  }
  g.block(0x223e61, [-1.983, 1.106, -2.047], [0.731, 0.217, 0.521])
  g.block(white, [-1.983, 1.238, -2.047], [0.758, 0.062, 0.547])
  g.disc(yellow, [-1.251, 0.333, -1.804], 0.235, 0.574, [0, 0, halfPi])
  g.block(black, [-1.252, 0.601, -1.84], [0.394, 0.187, 0.276])
  g.ring(0xe6a32b, [-1.25, 0.741, -1.647], 0.281, 0.028)
  for (const side of sides) g.disc(black, [-1.239 + side * 0.243, 0.177, -1.736], 0.13, 0.087, [0, 0, halfPi])
  // Leaning extension ladder at the right corner in the last wide shot.
  const tilt = -0.251
  for (const dx of [-0.251, 0.251]) g.block(steel, [3.147 + dx, 1.809, -0.701], [0.063, 3.738, 0.109], [tilt, 0, 0])
  for (let i = 0; i < 11; i++) {
    const y = 0.145 + 0.329 * i
    g.block(steel, [3.147, y, -0.701 + Math.tan(tilt) * (y - 1.809)], [0.489, 0.048, 0.094], [tilt, 0, 0])
  }
  g.mesh('Open bay and parts bench', garage, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }))
  const contactShade = apronShadow(garage)
  const workerShade = contactShade.clone()
  workerShade.name = 'Worker shadow'
  workerShade.visible = false
  garage.add(workerShade)
  return Object.assign(garage, { contactShade, workerShade })
}

function gate(g: Shapes, x: number, w: number) {
  const z = 3.565
  for (const side of sides) g.block(iron, [x + (side * w) / 2, 1.029, z], [0.076, 1.831, 0.075])
  for (const y of [0.267, 1.739]) g.block(iron, [x, y, z], [w, 0.054, 0.055])
  // Clip each diagonal of the diamond mesh to the fixed gate rails.
  const h = 1.47
  for (let a = -h + 0.365; a < w; a += 0.365) {
    const lo = Math.max(0, -a),
      hi = Math.min(h, w - a)
    for (const side of sides) {
      const start = x + side * (a + lo - w * 0.5),
        end = x + side * (a + hi - w * 0.5)
      paint(
        g,
        0x98928a,
        (start + end) / 2,
        0.267 + (hi + lo) / 2,
        z + 0.016,
        (hi - lo) * Math.SQRT2,
        0.021,
        (side * Math.PI) / 4,
      )
    }
  }
}

// Carson, 02:12 and 05:06. The gated yard and trailer lineup stay the same
// on day three. The chain and sprocket are on the parts bench in the bay.
export function workshopYard(g: Shapes) {
  partsBench(g, 2.43, -2.502, 0.11)
  for (const x of [0.32, 4.54]) {
    g.block(iron, [x, 1.29, -2.549], [1.341, 0.144, 0.624])
    for (const y of [1.86, 2.461]) {
      g.block(steel, [x, y, -2.57], [1.413, 0.073, 0.431])
      for (let j = 0; j < 3; j++) {
        const dx = x - 0.451 + 0.448 * j
        g.block([0x677982, 0xa17951, 0xc09651][j], [dx, y + 0.22, -2.536], [0.388, 0.336, 0.387])
        paint(g, white, dx, y + 0.223, -2.337, 0.167, 0.061)
      }
    }
  }
  for (let i = 0; i < 3; i++) g.disc(black, [0.32, 0.248 + 0.263 * i, -1.674], 0.381, 0.244)
  g.ring(iron, [0.32, 0.906, -1.674], 0.173, 0.029, front)
  // Rear lamps, hinges, reflectors and bracing on the tipped beds.
  for (const x of [6.3, 9]) {
    const colour = x === 9 ? 0x9a3024 : 0x303338
    for (const side of sides) {
      const dx = x + side * 1.086
      for (const z of [0.664, 1.526]) {
        g.disc(black, [dx, 0.497, z], 0.392, 0.265, [0, 0, halfPi])
        g.disc(steel, [dx + side * 0.136, 0.497, z], 0.205, 0.04, [0, 0, halfPi])
        g.disc(iron, [dx + side * 0.166, 0.497, z], 0.077, 0.042, [0, 0, halfPi])
      }
      g.block(steel, [dx, 0.566, 2.869], [0.182, 0.269, 0.099])
      paint(g, 0xe34428, dx, 0.572, 2.929, 0.138, 0.149)
      g.block(colour, [dx, 2.41, 0.444], [0.111, 0.103, 4.428], [0.48, 0, 0])
      for (let i = 0; i < 4; i++) {
        const dz = (i - 1.5) * 1.123
        g.block(
          colour,
          [x + side * 1.12, 1.95 - Math.sin(0.48) * dz, 0.21 + Math.cos(0.48) * dz],
          [0.065, 1.019, 0.091],
          [0.48, 0, 0],
        )
      }
    }
    g.block(iron, [x, 1.377, 2.392], [2.248, 0.102, 0.117], [0.48, 0, 0])
    for (let i = 0; i < 5; i++) paint(g, i === 2 ? white : 0xdd4826, x - 0.868 + 0.434 * i, 0.741, 2.871, 0.221, 0.065)
  }
  gate(g, 7.55, 4.873)
  g.block(yellow, [6.398, 1.195, 3.652], [1.496, 0.871, 0.088])
  g.disc(black, [6.398, 1.195, 3.706], 0.396, 0.058, front)
  for (const [word, y] of [
    ['WELLS', 1.303],
    ['CARGO', 1.101],
  ] as const)
    letters(g, word, 6.398, y, 3.771, 0.12, white)
  gate(g, -5.53, 4.493)
  plaque(g, 'UWS', -4.137, 1.168, 3.657, 1.168, 0.532, blue)
  // Open steel utility tower behind the row of white cargo boxes.
  for (const x of [-5.35, -3.923]) g.block(0x906147, [x, 4.209, -5.894], [0.106, 8.214, 0.119])
  for (let i = 0; i < 4; i++)
    for (const side of sides)
      g.rod(
        iron,
        [-4.637 + side * 0.715, 0.464 + i * 1.924, -5.894],
        [-4.637 - side * 0.715, 2.388 + i * 1.924, -5.894],
        0.037,
      )
  g.block(steel, [-4.637, 8.303, -5.894], [2.64, 0.136, 0.147])
}
