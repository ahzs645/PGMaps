import * as T from 'three'
import { TEAM_END, indexOf } from '../core/trip'
import { group, halfPi, Shapes, tau, type Point } from './shapes'
import { harmonyShape } from './vehicle/hood'

/** Contact with the wheel is shared by the mechanical steering and the wrists.
 * Its axis points down, so positive local rotation brings the right grip back. */
export const steeringAngle = (steer: number) => steer * 0.5
export const wheelCenter: Point = [0, 1.035, -0.111]
export const wheelTilt = 1.394
export const wheelRadius = 0.193

const stages = {
  strip: indexOf('sphere'),
  jacket: indexOf('rack'),
  storm: indexOf('crystal'),
  repair: indexOf('epoxy'),
  firstCamp: indexOf('rice'),
}
const michael = ['first', 'solo', 'finale', 'armour', 'rain'] as const
type Outfit = (typeof michael)[number] | 'ed' | 'redTee' | 'blueTee'
const shortSleeves = (outfit: Outfit) => outfit === 'finale' || outfit === 'redTee' || outfit === 'blueTee'
export function michaelStyle(index: number, replay: number | null) {
  if (index <= TEAM_END) return 0
  if (index >= stages.strip) return 2
  if (index >= stages.jacket || (index === stages.firstCamp && (replay === null || replay >= 1405))) return 1
  // The rain jacket stays off once the sun is up at the epoxy camp.
  if (index === stages.repair && replay !== null && replay >= 1736) return 3
  if (index >= stages.storm && index <= stages.repair) return 4
  return 3
}

const black = 0x16181b,
  rubber = 0x252629,
  trim = 0x44444a,
  silver = 0xb9b7ab
const axle: Point = [0, 0, halfPi]
const both = [-1, 1]
const skin = 0xe1a07b
type Section = [height: number, width: number, depth: number, offset?: number, tint?: number]

/** Loft the cut of a garment from hem to collar. Each section changes the
 * silhouette of the cloth, with no intersections at the shoulders. */
function profile(g: Shapes, tint: number, rows: Section[], steps = 10) {
  const start = g.p.length / 3
  for (let j = 0; j < rows.length; j++) {
    const [y, w, d, z = 0, paint = tint] = rows[j]
    for (let k = 0; k < steps; k++) {
      const a = (k * tau) / steps
      const p = g.point(w * Math.sin(a), y, z + d * Math.cos(a), paint)
      if (j) {
        const next = k + 1 === steps ? p - steps + 1 : p + 1
        g.quad(p - steps, next - steps, next, p)
      }
    }
  }
  const top = start + (rows.length - 1) * steps
  for (let k = 1; k < steps - 1; k++) {
    g.face(start, start + k + 1, start + k)
    g.face(top, top + k, top + k + 1)
  }
}

const coats: Record<Outfit, number> = {
  first: 0x393335,
  ed: 0xb4b2af,
  solo: 0x566346,
  armour: 0x262832,
  rain: 0x1d61bf,
  finale: 0xf4f2ec,
  redTee: 0xaf3433,
  blueTee: 0x4878ba,
}
const pants: Record<Outfit, number> = {
  first: 0x967557,
  ed: 0x646468,
  solo: 0x303235,
  armour: 0x24272a,
  rain: 0x252934,
  finale: 0xaba291,
  redTee: 0x42413c,
  blueTee: 0x666763,
}

function jacket(outfit: Outfit) {
  const g = new Shapes()
  const ed = outfit === 'ed',
    tee = shortSleeves(outfit),
    rain = outfit === 'rain',
    armour = outfit === 'armour'
  const cloth = coats[outfit]
  const border = armour ? 0xefefed : ed ? 0x404247 : outfit === 'solo' ? 0x444c36 : 0x787573
  profile(g, cloth, [
    [0.035, 0.202, 0.149, 0, tee ? cloth : rubber],
    [0.073, 0.218, 0.155],
    [0.117, 0.212, 0.16],
    [0.18, 0.197, 0.135],
    [0.354, 0.227, 0.145],
    [0.444, 0.24, 0.14],
    [0.486, 0.217, 0.118],
    [0.52, 0.104, 0.088],
  ])
  profile(g, skin, [
    [0.488, 0.078, 0.078],
    [0.628, 0.077, 0.081],
    [0.701, 0.061, 0.067],
  ])
  if (tee) {
    profile(g, outfit === 'redTee' ? 0x903336 : outfit === 'blueTee' ? 0x274a7a : 0xc8c8c3, [
      [0.503, 0.114, 0.098],
      [0.525, 0.094, 0.091],
    ])
    return g
  }
  profile(g, black, [
    [0.498, 0.121, 0.095],
    [0.548, 0.112, 0.102],
    [0.581, 0.103, 0.093],
  ])
  g.block(black, [0, 0.291, -0.148], [0.018, 0.45, 0.013])
  g.block(silver, [0, 0.415, -0.162], [0.013, 0.053, 0.01])
  for (const s of both) {
    g.block(border, [s * 0.147, 0.398, -0.117], [0.128, 0.024, 0.013], [0, -s * 0.53, -s * 0.065])
    g.block(rubber, [s * 0.118, 0.179, -0.117], [0.027, 0.121, 0.016], [0, -s * 0.4, s * 0.29])
    // High-contrast harness, webbing and the chest-mounted action camera.
    g.rod(black, [s * 0.129, 0.505, -0.082], [s * 0.122, 0.317, -0.13], 0.023)
    g.rod(black, [s * 0.129, 0.505, -0.082], [s * 0.13, 0.511, 0.106], 0.024)
    g.rod(black, [s * 0.128, 0.487, 0.087], [s * 0.137, 0.34, 0.153], 0.022)
    g.block(trim, [s * 0.126, 0.403, -0.125], [0.052, 0.04, 0.013], [-0.28, 0, 0])
    g.block(black, [s * 0.203, 0.314, 0], [0.076, 0.05, 0.197])
    g.block(black, [s * 0.142, 0.314, -0.102], [0.194, 0.05, 0.044], [0, -s * 0.456, 0])
  }
  g.block(black, [0, 0.332, -0.17], [0.127, 0.086, 0.077])
  g.block(0x53585d, [-0.024, 0.336, -0.21], [0.04, 0.031, 0.006])
  g.block(0xff5720, [-0.026, 0.361, -0.21], [0.02, 0.006, 0.007])
  g.rod(0x7f8584, [0.032, 0.337, -0.205], [0.032, 0.337, -0.228], 0.026)
  g.rod(0x203547, [0.032, 0.337, -0.224], [0.032, 0.337, -0.234], 0.019)
  if (ed || rain) {
    if (rain) g.oval(0x254686, [0, 0.41, 0.133], [0.187, 0.124, 0.106])
    g.block(black, [0, 0.314, 0.135], [0.385, 0.05, 0.045])
    return g
  }
  // A tall black daypack with a rolled hood above the top seam.
  profile(g, 0x202126, [
    [0.124, 0.127, 0.074, 0.192],
    [0.179, 0.167, 0.098, 0.207],
    [0.396, 0.167, 0.097, 0.211],
    [0.465, 0.141, 0.078, 0.204],
    [0.484, 0.104, 0.071, 0.198],
  ])
  profile(g, 0x37383b, [
    [0.155, 0.098, 0.037, 0.3],
    [0.199, 0.13, 0.042, 0.296],
    [0.323, 0.121, 0.043, 0.304],
    [0.355, 0.085, 0.034, 0.3],
  ])
  g.rod(trim, [-0.093, 0.478, 0.223], [-0.073, 0.523, 0.228], 0.013)
  g.rod(trim, [-0.073, 0.523, 0.228], [0.073, 0.523, 0.228], 0.013)
  g.rod(trim, [0.093, 0.478, 0.223], [0.073, 0.523, 0.228], 0.013)
  for (const side of both) {
    g.block(black, [side * 0.113, 0.312, 0.321], [0.029, 0.295, 0.023], [0.033, 0, -side * 0.029])
    g.block(0x666969, [side * 0.108, 0.227, 0.34], [0.043, 0.028, 0.016])
    g.block(0x27272a, [side * 0.17, 0.236, 0.207], [0.041, 0.164, 0.107])
    g.rod(trim, [side * 0.159, 0.277, 0.224], [side * 0.147, 0.372, 0.275], 0.011)
    g.rod(0x828383, [side * 0.165, 0.237, 0.261], [side * 0.148, 0.288, 0.254], 0.008)
  }
  for (let row = 0; row < 2; row++) g.block(0x16191c, [0, 0.209 + 0.057 * row, 0.346], [0.251, 0.021, 0.012])
  g.block(0xc1b49a, [0, 0.327, 0.349], [0.071, 0.016, 0.008])
  g.block(0xeee8d7, [0, 0.4, 0.313], [0.029, 0.023, 0.009], [0, 0, 0.76])
  return g
}
function face(outfit: Outfit) {
  const g = new Shapes()
  const ed = outfit === 'ed' || outfit === 'redTee' || outfit === 'blueTee'
  const hair = ed ? 0x8e5e30 : 0x32211b
  profile(
    g,
    skin,
    [
      [-0.132, 0.053, 0.065, -0.027, ed ? hair : skin],
      [-0.105, 0.08, 0.09, -0.01, ed ? hair : skin],
      [-0.043, 0.106, 0.104],
      [0.019, 0.112, 0.11],
      [0.084, 0.104, 0.1],
      [0.115, 0.069, 0.073],
    ],
    14,
  )
  g.stone(0xd78e64, [0, -0.022, -0.11], [0.019, 0.03, 0.021])
  for (const side of both) {
    g.stone(0xc3845e, [side * 0.105, -0.026, 0.005], [0.021, 0.036, 0.022])
    g.stone(0x32251e, [side * 0.044, 0.006, -0.108], [0.011, 0.013, 0.009])
    g.stone(0xefe0cc, [side * 0.044 - 0.002, 0.009, -0.115], [0.003, 0.003, 0.003])
    g.block(hair, [side * 0.047, 0.032, -0.101], [0.047, 0.009, 0.005], [0, -0.39 * side, -0.08 * side])
    g.rod(ed ? 0x583525 : 0x864839, [0, -0.071, -0.108], [side * 0.032, -0.064, -0.1], 0.005)
    if (!ed) {
      g.ring(0x29292c, [side * 0.05, 0.004, -0.119], 0.042, 0.0038)
      g.rod(0x443a33, [side * 0.091, 0.015, -0.12], [side * 0.113, 0.001, 0.01], 0.0038)
      g.block(0xe6e1cf, [side * 0.05 - 0.018, 0.036, -0.122], [0.022, 0.004, 0.006], [0, 0, 0.45])
    }
  }
  if (!ed) g.block(0x282827, [0, 0.009, -0.12], [0.025, 0.007, 0.007])
  // Side part, uneven fringe and a little hair behind the ears.
  profile(g, hair, [
    [0.052, 0.124, 0.114, 0.011],
    [0.109, 0.129, 0.122, 0.014],
    [0.15, 0.086, 0.102, 0.015],
    [0.172, 0.035, 0.053],
  ])
  g.oval(hair, [0, 0.027, 0.068], [0.119, 0.099, 0.075])
  for (const side of both) {
    g.stone(hair, [side * 0.105, 0.053, 0.012], [0.028, 0.077, 0.073], [0.38, 0, -0.23 * side])
    g.stone(hair, [side * 0.054, -0.004, 0.089], [0.061, 0.085, 0.04], [-0.13, 0, 0.23 * side])
    g.stone(hair, [side * 0.091, 0.012, 0.071], [0.043, 0.079, 0.04], [-0.22, 0, 0.28 * side])
    for (let i = 0; i < 4; i++) {
      g.stone(
        i % 2 ? hair : ed ? 0xa0784b : 0x462c20,
        [side * 0.022 * (i + 1) - 0.017, 0.097 - 0.009 * i + 0.014 * side, -0.107 + 0.012 * i],
        [0.041, 0.068, 0.036],
        [0.22, -0.15 * side, 0.35 * side - 0.04 * i],
      )
    }
  }
  return g
}

/** Curved strips wrap around the face. Their baked colour gradients keep
 * the reflective visor readable in engines without an environment map. */
function shield(g: Shapes, rows: Section[]) {
  const count = 16
  let previous = -1
  for (const [y, w, d, z = 0, tint = black] of rows) {
    const start = g.p.length / 3
    for (let k = 0; k <= count; k++) {
      const a = (k / count - 0.5) * Math.PI
      g.point(-w * Math.sin(a), y, z - d * Math.cos(a), tint)
    }
    if (previous >= 0) for (let k = 0; k < count; k++) g.quad(previous + k, previous + k + 1, start + k + 1, start + k)
    previous = start
  }
}

function helmet(outfit: Outfit) {
  const g = new Shapes()
  const closed = outfit === 'first',
    ed = outfit === 'ed'
  const paint = closed ? 0x23242b : ed ? 0xe5e2d9 : 0xdadbdc
  profile(
    g,
    paint,
    [
      [-0.127, 0.143, 0.1, 0.079, black],
      [-0.055, 0.171, 0.099, 0.075],
      [0.052, 0.176, 0.144, 0.048],
      [0.086, 0.173, 0.19, -0.002],
      [0.139, 0.145, 0.153, 0.01],
      [0.179, 0.089, 0.112, 0.016],
      [0.193, 0.048, 0.068, 0.012],
    ],
    16,
  )
  for (const s of both) {
    g.oval(black, [s * 0.133, -0.041, -0.032], [0.043, 0.108, 0.085])
    g.stone(paint, [s * 0.152, -0.024, 0.005], [0.043, 0.119, 0.123])
    g.disc(trim, [s * 0.18, 0.028, -0.021], 0.04, 0.015, axle)
    g.disc(silver, [s * 0.19, 0.028, -0.021], 0.016, 0.012, axle)
    g.block(black, [s * 0.072, 0.168, -0.062], [0.041, 0.016, 0.055], [0.36, 0, -s * 0.41])
    g.block(closed ? 0x7b7b78 : trim, [s * 0.075, 0.036, 0.18], [0.053, 0.015, 0.021], [0, s * 0.42, 0])
  }
  for (const s of both) g.block(black, [s * 0.055, -0.064, 0.169], [0.105, 0.016, 0.009], [0, 0.21 * s, 0])
  g.block(closed ? 0xa69d8b : trim, [0, 0.093, 0.184], [0.081, 0.019, 0.009])
  if (closed) {
    g.soft(0x202127, [0, -0.112, -0.089], [0.3, 0.099, 0.296], 0.047, [0.161, 0, 0])
    for (let i = 0; i < 3; i++)
      g.block(0x494c50, [0, -0.097 - i * 0.013, -0.238], [0.084 - i * 0.013, 0.006, 0.011], [0.15, 0, 0])
    g.block(black, [0, -0.163, -0.147], [0.193, 0.034, 0.048])
  } else {
    // Lifted chin bar and microphone seen on the ride over Potosi.
    shield(g, [
      [0.079, 0.182, 0.181, -0.021, black],
      [0.096, 0.185, 0.196, -0.021, black],
      [0.111, 0.185, 0.2, -0.021, paint],
      [0.156, 0.177, 0.191, -0.021, paint],
      [0.182, 0.148, 0.17, -0.008, trim],
      [0.196, 0.13, 0.13, 0, paint],
    ])
    for (const side of both) g.rod(paint, [side * 0.181, 0.099, -0.04], [side * 0.18, 0.036, -0.04], 0.018)
    g.rod(black, [0.139, -0.038, -0.062], [0.103, -0.082, -0.154], 0.008)
    g.stone(black, [0.104, -0.081, -0.158], [0.026, 0.024, 0.026])
  }
  return g
}

function visor() {
  const g = new Shapes()
  shield(g, [
    [-0.079, 0.167, 0.203, -0.035, 0x122031],
    [-0.07, 0.178, 0.212, -0.035, 0x0053a0],
    [-0.004, 0.185, 0.22, -0.035, 0x009be7],
    [0.047, 0.187, 0.211, -0.035, 0x2dc5ff],
    [0.056, 0.186, 0.21, -0.035, 0x91d8fd],
    [0.077, 0.177, 0.19, -0.035, 0x0565ae],
    [0.091, 0.164, 0.177, -0.028, 0x10161e],
  ])
  return g
}

function lowerBody(outfit: Outfit, pose: 'ride' | 'stand' | 'kneel') {
  const g = new Shapes()
  const cloth = pants[outfit]
  const standing = pose === 'stand',
    kneel = pose === 'kneel'
  const sole = 0x242225
  g.oval(cloth, [0, 0.014, 0], [0.209, 0.121, 0.181])
  for (const s of both) {
    const hip: Point = [s * 0.119, 0.023, 0]
    const knee: Point = standing
      ? [s * 0.169, -0.391, -0.046]
      : kneel
        ? [s * 0.157, -0.198, -0.282]
        : [s * 0.307, -0.105, -0.37]
    const ankle: Point = standing
      ? [s * 0.205, -0.78, 0.02]
      : kneel
        ? [s * 0.155, -0.22, 0.102]
        : [s * 0.34, -0.413, -0.37]
    g.rod(cloth, hip, knee, 0.112)
    g.oval(cloth, knee, [0.101, 0.109, 0.108])
    g.rod(cloth, knee, ankle, 0.098, 'taper')
    if (kneel) {
      g.oval(cloth, ankle, [0.069, 0.069, 0.076])
      g.soft(rubber, [s * 0.156, -0.17, 0.187], [0.146, 0.244, 0.149], 0.056)
      g.block(sole, [s * 0.156, -0.168, 0.251], [0.148, 0.24, 0.034])
      continue
    }
    const [x, y, z] = ankle
    if (!standing) g.rod(cloth, [s * 0.32, -0.21, -0.37], [s * 0.33, -0.24, -0.368], 0.093)
    g.rod(trim, [x, y - 0.033, z + 0.001], [x, y + 0.053, z + 0.003], 0.075)
    g.soft(0x333335, [x, y - 0.042, z - 0.047], [0.153, 0.11, 0.282], 0.044)
    g.block(sole, [x, y - 0.092, z - 0.046], [0.164, 0.033, 0.292])
    for (let i = 0; i < 3; i++) g.block(0x77716c, [x, y + 0.012, z - 0.093 + i * 0.018], [0.078, 0.008, 0.008])
    g.block(0x6a6765, [x, y - 0.057, z - 0.184], [0.117, 0.018, 0.014])
  }
  return g
}

const upperLength = 0.304,
  lowerLength = 0.337
function sleeve(outfit: Outfit) {
  const g = new Shapes(),
    cloth = coats[outfit]
  const colour = outfit === 'armour' ? 0xedeae6 : outfit === 'ed' ? 0x43484e : outfit === 'first' ? 0xaaa398 : cloth
  const short = shortSleeves(outfit)
  profile(g, cloth, [
    [-0.092, 0.026, 0.029],
    [-0.056, 0.079, 0.084],
    [0.007, 0.096, 0.097, 0, outfit === 'armour' ? colour : cloth],
    [0.05, 0.098, 0.099, 0, outfit === 'armour' ? colour : cloth],
    [0.089, 0.092, 0.093],
    [0.1, 0.094, 0.094, 0, colour],
    [0.116, 0.091, 0.091, 0, colour],
    [0.13, 0.09, 0.09],
    [0.168, 0.087, 0.086],
    [0.177, 0.085, 0.085],
    [0.18, 0.065, 0.064, 0, short ? skin : cloth],
    [0.225, 0.075, 0.073, 0, short ? skin : cloth],
    [0.281, 0.062, 0.062, 0, short ? skin : rubber],
    [upperLength, 0.061, 0.061, 0, short ? skin : rubber],
    [0.349, 0.041, 0.04, 0, short ? skin : rubber],
  ])
  return g
}
function forearm(outfit: Outfit) {
  const g = new Shapes()
  const bare = shortSleeves(outfit),
    cloth = bare ? skin : coats[outfit]
  profile(g, cloth, [
    [-0.046, 0.032, 0.034],
    [0.003, 0.065, 0.065],
    [0.064, 0.075, 0.074],
    [0.08, 0.073, 0.074],
    [0.11, 0.075, 0.07],
    [0.174, 0.062, 0.062],
    [0.23, 0.049, 0.051, 0, bare ? skin : rubber],
    [0.25, 0.055, 0.054, 0, bare ? skin : trim],
    [0.26, 0.054, 0.054, 0, bare ? skin : trim],
    [0.319, 0.039, 0.039, 0, bare ? skin : black],
  ])
  if (bare) g.rod(black, [0, 0.238, 0], [0, 0.255, 0], 0.058)
  return g
}
function hand(outfit: Outfit, s: number) {
  const g = new Shapes()
  const bare = shortSleeves(outfit) || outfit === 'ed'
  const palm = bare ? skin : outfit === 'solo' ? 0xa5a8a0 : 0x23262a
  g.soft(palm, [0, 0.014, 0.007], [0.096, 0.077, 0.105], 0.033)
  g.stone(palm, [s * 0.019, 0.013, 0.047], [0.043, 0.037, 0.057])
  g.rod(palm, [-s * 0.032, 0.019, 0.039], [-s * 0.044, 0.005, -0.021], 0.021)
  for (let j = 0; j < 4; j++) {
    const z = j * 0.021 - 0.044
    g.rod(bare ? skin : rubber, [s * 0.036, 0.028, z], [s * 0.036, -0.016, z], 0.012)
    g.rod(bare ? skin : black, [s * 0.036, -0.018, z], [-s * 0.008, -0.023, z], 0.012)
  }
  if (!bare) g.block(trim, [0, 0.051, 0.004], [0.054, 0.013, 0.047])
  return g
}

function arm(rider: T.Group, outfit: Outfit, side: number, fabric: T.MeshStandardMaterial) {
  const upper = sleeve(outfit).mesh('Sleeve', rider, fabric)
  const lower = forearm(outfit).mesh('Forearm', rider, fabric)
  const grip = hand(outfit, side).mesh('Grip', rider, fabric)
  return { side, upper, lower, grip }
}

/** Position both arms with a two-bone solve in the rider's local frame.
 * The shoulder follows the torso, the palm stays fixed to its contact, and
 * the elbow bends out and down. No geometry needs to change during a ride. */
const axis = new T.Vector3(0, 1, 0)
const reach = new T.Vector3(),
  bend = new T.Vector3(),
  segment = new T.Vector3()
function aim(mesh: T.Mesh, tip: T.Vector3) {
  segment.subVectors(tip, mesh.position)
  mesh.quaternion.setFromUnitVectors(axis, segment.normalize())
}
function fitArm({ upper, lower, grip, side }: ReturnType<typeof arm>, torso: T.Mesh, spread = 0.46, back = 0.66) {
  upper.position.set(0.216 * side, 0.448, 0).applyMatrix4(torso.matrix)
  reach.subVectors(grip.position, upper.position)
  const span = reach.length()
  const along = Math.min(upperLength, (upperLength ** 2 - lowerLength ** 2 + span ** 2) / (2 * span))
  reach.normalize()
  bend.set(spread * side, -1, back)
  bend.addScaledVector(reach, -bend.dot(reach)).setLength(Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)))
  lower.position.copy(upper.position).addScaledVector(reach, along).add(bend)
  aim(upper, lower.position)
  aim(lower, grip.position)
}

export function makeRiders(root: T.Group, ed: boolean, fabric: T.MeshStandardMaterial, enamel: T.MeshStandardMaterial) {
  const glass = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.26 })
  const outfits: readonly Outfit[] = ed ? ['ed', 'redTee', 'blueTee'] : michael
  return outfits.map((outfit) => {
    const rider = group(root, outfit)
    const torso = jacket(outfit).mesh('Rider', rider, fabric)
    const seated = lowerBody(outfit, 'ride').mesh('Boots', rider, fabric)
    const trousers = outfit === 'finale' ? 'armour' : outfit
    const kneeling = outfit === 'redTee' ? null : lowerBody(trousers, 'kneel').mesh('Kneeling', rider, fabric)
    const standing =
      trousers === 'ed' ||
      trousers === 'armour' ||
      trousers === 'solo' ||
      trousers === 'first' ||
      shortSleeves(trousers)
        ? lowerBody(trousers, 'stand').mesh('Standing', rider, fabric)
        : null
    const head = group(torso, 'Head')
    const hair = face(outfit).mesh('Face', head, fabric)
    const shell = group(head, 'Helmet')
    if (!shortSleeves(outfit)) {
      helmet(outfit).mesh('Shell', shell, enamel)
      if (outfit === 'first') visor().mesh('Visor', shell, glass)
    }
    const arms = both.map((s) => arm(rider, outfit, s, fabric))
    return { rider, head, torso, arms, seated, kneeling, standing, shell, hair, outfit }
  })
}
type Riders = ReturnType<typeof makeRiders>

const center = new T.Vector3(...wheelCenter)
export function poseRider(parts: Riders, style: number, steer: number, wobble: number, firstPerson: boolean) {
  for (let i = 0; i < parts.length; i++) parts[i].rider.visible = i === style
  const { rider, head, torso, arms, seated, kneeling, standing, shell, hair, outfit } = parts[style]
  rider.position.set(0, 0.882, 0.369)
  rider.quaternion.identity()
  seated.visible = true
  if (kneeling) kneeling.visible = false
  if (standing) standing.visible = false
  torso.visible = head.visible = !firstPerson
  hair.visible = outfit !== 'first'
  shell.visible = true
  torso.rotation.set(-0.205 - wobble * 0.47, -steer * 0.117, -steer * 0.068, 'YXZ')
  torso.updateMatrix()
  head.position.set(0, 0.735 - wobble * 0.41, 0)
  head.rotation.set(0.17, -steer * 0.195, steer * 0.045)
  for (const limb of arms) {
    const { side, grip } = limb
    const turn = steeringAngle(steer) - 0.18 * side
    grip.rotation.set(wheelTilt - halfPi, -turn, 0)
    grip.position
      .set(side * wheelRadius, 0, 0)
      .applyQuaternion(grip.quaternion)
      .add(center)
      .sub(rider.position)
    fitArm(limb, torso)
  }
}

const crossBody = new T.Vector3(1, 0, 0),
  incline = new T.Quaternion()
const yaw = new T.Vector3(0, 1, 0),
  stance = new T.Quaternion(),
  slope = new T.Euler(),
  inverse = new T.Quaternion(),
  site = new T.Vector3()

/** Keep the active character in the same scene hierarchy. Compensate for
 * the mower's pitch and roll when placing the rider on rough ground. */
function dismount(part: Riders[number], at: T.Vector3, turn: T.Quaternion, onFeet = false) {
  const { rider, torso, head, seated, kneeling, standing, shell, hair } = part
  const mower = rider.parent!
  mower.worldToLocal(rider.position.copy(at))
  inverse.copy(mower.quaternion).invert()
  rider.quaternion.copy(turn).premultiply(inverse)
  seated.visible = false
  if (kneeling) kneeling.visible = !onFeet
  if (standing) standing.visible = onFeet
  torso.visible = head.visible = hair.visible = true
  shell.visible = false
  head.position.set(0, 0.735, 0)
}

type Height = (x: number, s: number) => number
function standOrKneel(part: Riders[number], at: T.Vector3, turn: number, height: Height, onFeet: boolean) {
  // Fit the support plane to both soles (or knees and tucked boots).
  // Pivot about the ground so the stance stays clear of the wheels.
  const sin = Math.sin(turn),
    cos = Math.cos(turn)
  const footing = (x: number, z: number) => height(at.x + cos * x + sin * z, -at.z + sin * x - cos * z)
  const half = onFeet ? 0.205 : 0.157
  const front = onFeet ? -0.192 : -0.282,
    back = onFeet ? 0.1 : 0.186
  const fl = footing(-half, front),
    fr = footing(half, front)
  const bl = footing(-half, back),
    br = footing(half, back)
  const bank = (fr + br - fl - bl) / (4 * half)
  const rise = (bl + br - fl - fr) / (2 * (back - front))
  const base = (fl + fr) * 0.5 - front * rise
  stance.setFromEuler(slope.set(-Math.atan(rise), turn, Math.atan(bank), 'YXZ'))
  const { x, z } = at
  site.set(0, onFeet ? 0.889 : 0.307, 0).applyQuaternion(stance)
  site.x += x
  site.y += base
  site.z += z
  dismount(part, site, stance, onFeet)
}

export type RepairView = 'hood' | 'rear' | 'ground'
/** Reach both hands to the moving parts in world space. The worker stands
 * over the open engine and kneels next to the rack or loose pulley. */
export function workOnMower(
  parts: Riders,
  at: T.Vector3,
  turn: number,
  work: RepairView,
  left: T.Vector3,
  right: T.Vector3,
  time: number,
  height: Height,
) {
  const part = parts.find((p) => p.rider.visible)
  if (!part?.kneeling) return
  const onFeet = work === 'hood' && !!part.standing
  const { rider, head, torso, arms } = part
  standOrKneel(part, at, turn, height, onFeet)
  const motion = Math.sin(time * 3.4)
  const lean = onFeet ? 0.78 : work === 'rear' ? 0.315 : 0.54
  torso.rotation.set(-lean + 0.017 * motion, 0.02 * motion, -0.01)
  torso.updateMatrix()
  head.rotation.set((onFeet ? -0.3 : -0.15) - 0.045 * motion, 0.117 * Math.sin(time * 1.73), 0.015)
  for (const limb of arms) {
    const { side, grip } = limb
    rider.worldToLocal(grip.position.copy(side < 0 ? left : right))
    grip.rotation.set(onFeet ? 0.36 : 0.64, side * 0.12 + (side > 0 ? 0.34 : 0.096) * motion, -side * 0.21)
    fitArm(limb, torso, onFeet ? 0.17 : undefined)
  }
}

// For the overhead inspection the rider lies on his back with his head
// between the axles. Reuse the straight legs and turn both elbows outward
// so the forearms reach up to the footboard without going through the slab.
export function inspectUnderside(
  parts: Riders,
  retreat: number,
  time: number,
  axle?: { height: Height; grip: T.Vector3; spin: boolean },
) {
  const part = parts.find((p) => p.rider.visible)
  if (!part?.standing) return
  const { rider, torso, head, arms } = part
  const mower = rider.parent!
  const slide = 0.34 * retreat
  mower.localToWorld(site.set(axle ? -1.108 : -1.08 - slide, 0.182, axle ? -0.066 : -0.117))
  stance.setFromEuler(slope.set(halfPi, mower.rotation.y + halfPi, 0, 'YXZ'))
  if (axle) {
    // The service apron is level, while out on the trail his shoulders
    // can be several centimetres above his heels.
    const a = site.x,
      b = -site.z
    const gradient = (dx: number) =>
      axle.height(a + Math.cos(mower.rotation.y) * dx, b + Math.sin(mower.rotation.y) * dx)
    const neck = gradient(0.7)
    site.y = gradient(-0.1) + 0.18
    const rise = (neck + 0.189 - site.y) / 0.7
    stance.multiply(incline.setFromAxisAngle(crossBody, -Math.atan(rise)))
  }
  dismount(part, site, stance, true)
  torso.rotation.set(axle ? 0.015 : 0.037, 0, 0)
  torso.updateMatrix()
  if (axle) {
    // Tuck the chin clear of the frame rail and look at the working hand.
    head.position.y -= 0.024
    head.rotation.set(0.587, -1.05 + 0.154 * Math.sin(time * 1.4), 0)
  } else head.rotation.set(-0.08, 0.19 * Math.sin(time * 1.4), 0)
  for (const limb of arms) {
    const { side, grip } = limb
    const motion = Math.sin(time * 3.9 + side)
    if (axle) {
      if (side > 0) rider.worldToLocal(grip.position.copy(axle.grip))
      else grip.position.set(-0.11, 0.245, -0.19)
      if (side < 0) grip.rotation.set(-0.12, 0.19 * motion, -0.13)
      else if (axle.spin) grip.rotation.set(1.337, -0.32 + 0.09 * motion, -0.44)
      else grip.rotation.set(0.53, -1.031 + 0.14 * motion, -0.19)
      fitArm(limb, torso, side > 0 ? -1.35 : 1.56, side > 0 ? 0.16 : -0.18)
      continue
    }
    grip.position.set(-0.306 - 0.65 * slide + 0.024 * motion, 0.284 + 0.022 * motion, -0.12 - side * 0.176)
    mower.localToWorld(grip.position)
    rider.worldToLocal(grip.position)
    // Let go of the rail as he slides out and rests his arms at his sides.
    grip.position.lerp(site.set(side * 0.283, -0.132, 0.059), retreat)
    const arc = Math.sin(Math.PI * retreat)
    grip.position.x += side * 0.142 * arc
    grip.position.z -= 0.321 * arc
    grip.rotation.set(-0.07, 0.28 * motion, side * 0.14)
    fitArm(limb, torso, 1.56, -0.65)
  }
}

export function kneelAtCamp(parts: Riders, camp: T.Group, pegs: number, time: number) {
  const part = parts.find((p) => p.rider.visible)
  if (!part?.kneeling) return
  const { torso, arms, head } = part
  const cooking = pegs === 4
  const tap = 0.5 + 0.5 * Math.cos(time * (cooking ? 2 : 5.2))
  const turn = cooking ? 1.98 : 1.83
  site.set(cooking ? 1.32 : 1.86, 0.31, cooking ? 0.907 : 0.45).add(camp.position)
  dismount(part, site, stance.setFromAxisAngle(yaw, turn))
  torso.rotation.set(cooking ? -0.4 : -0.71 + 0.047 * tap, 0.06, 0.072)
  torso.updateMatrix()
  head.rotation.set(cooking ? -0.11 : 0.065, -0.11, 0.054)
  for (const limb of arms) {
    const { side, grip } = limb
    grip.rotation.set(0.78, 0.18 * side, 0)
    if (cooking) grip.position.set(side * 0.134, 0.12 + 0.023 * tap, -0.526 + side * 0.065)
    else grip.position.set(side * 0.139, -0.128 + (side === 1 ? 0.118 * tap : 0), -0.586)
    fitArm(limb, torso)
  }
}

/** At 04:34 Michael is off the mower in a white tee. One hand steadies
 * the tread while the other follows the near edge as the tyre tips up. */
export function inspectTyre(parts: Riders, wheel: T.Mesh, height: Height, time: number, turn: number, lift: number) {
  const part = parts.find((p) => p.outfit === 'finale')
  if (!part) return
  for (const p of parts) p.rider.visible = p === part
  const { rider, torso, head, arms } = part
  wheel.getWorldPosition(site)
  site.x += Math.sin(turn) * 0.63
  site.z += Math.cos(turn) * 0.63
  standOrKneel(part, site, turn, height, false)
  const motion = Math.sin(time * 2.8)
  torso.rotation.set(-0.78 + 0.18 * lift + 0.024 * motion, -0.026, -0.014)
  torso.updateMatrix()
  head.rotation.set(-0.12 - 0.041 * motion, 0.09 * motion, 0.035)
  for (const limb of arms) {
    const { side, grip } = limb
    const arc = side < 0 ? 0.55 : 2.61 - 1.79 * lift
    grip.position.set(side < 0 ? 0.06 - 0.12 * lift : 0.06, Math.cos(arc) * 0.183, Math.sin(arc) * 0.183)
    wheel.localToWorld(grip.position)
    rider.worldToLocal(grip.position)
    grip.rotation.set(0.52 + 0.18 * motion, 0.16 * side, -0.24 * side)
    fitArm(limb, torso)
  }
}

/** At 15:42 Ed steps back and shows the result of the steering repair.
 * The lowered wrist carries the same spanner as the linkage shot. */
export function standByMower(parts: Riders, height: Height, time: number, [x, , z]: Point = [-0.962, 0, -0.393]) {
  const part = parts.find((p) => p.rider.visible)
  if (!part?.standing) return
  const { rider, torso, head, arms } = part
  const mower = rider.parent!
  mower.localToWorld(site.set(x, 0, z))
  standOrKneel(part, site, mower.rotation.y - 0.422, height, true)
  const motion = Math.sin(time * 2.63)
  torso.rotation.set(-0.027, 0.062, -0.046 + 0.012 * motion)
  torso.updateMatrix()
  head.rotation.set(0.008 + 0.054 * motion, 0.08 * Math.sin(time * 1.61), 0.03)
  for (const limb of arms) {
    const { side, grip } = limb
    grip.position.set(side * 0.308, -0.156, -0.076 + side * 0.046 * motion)
    grip.rotation.set(1.24, 0.042 * motion, -0.17 * side)
    fitArm(limb, torso)
  }
  return arms[1].grip
}

/** In the same shot Ed holds his injured hand aloft by the tractor. */
export function raiseHand(parts: Riders, height: Height, time: number) {
  const part = parts.find((p) => p.outfit === 'redTee')
  if (!part) return
  for (const p of parts) p.rider.visible = p === part
  const { rider, torso, head, arms } = part
  const mower = rider.parent!
  mower.localToWorld(site.set(-0.04, 0, 1.82))
  standOrKneel(part, site, mower.rotation.y - 2.14, height, true)
  const motion = Math.sin(time * 3.1)
  torso.rotation.set(-0.031, -0.091, -0.023)
  torso.updateMatrix()
  head.rotation.set(0.05, 0.08 * motion, 0.018)
  for (const limb of arms) {
    const { side, grip } = limb
    if (side < 0) {
      grip.position.set(-0.37 + 0.067 * motion, 1.007, -0.146)
      grip.rotation.set(-0.32, 0.23, -0.18 * motion)
    } else {
      grip.position.set(0.288, -0.144, -0.117)
      grip.rotation.set(1.2, 0.15, -0.11)
    }
    fitArm(limb, torso)
  }
}

/** The brief low-angle cut at 37:48. The crown falls gently towards the
 * nose, so the feet rest at the height of the sheet under the soles. Keep both boots on the lid when the gravel tilts it. */
export function onBonnet(parts: Riders, t: number) {
  const part = parts.find((p) => p.rider.visible)
  if (!part?.standing) return
  const { rider, torso, head, arms, seated, standing } = part
  rider.position.set(0, harmonyShape(0.222, 0.922, -0.538)[1] + 0.889, -0.512)
  seated.visible = false
  standing.visible = true
  const rise = 1 - Math.min(1, Math.max(0, (t - 2267) / 0.66))
  const nod = 0.063 * Math.cos(6 * t)
  torso.rotation.set(-0.065 - 0.667 * rise, nod * 0.72, 0.056 * nod)
  torso.updateMatrix()
  head.rotation.set(-0.135 + rise * 0.43 + nod * 0.53, 0.19 + nod, 0)
  for (const limb of arms) {
    const { side, grip } = limb
    grip.position.set(side * (0.39 - 0.065 * rise), 0.004 - 0.085 * rise, -0.23 - 0.34 * rise)
    grip.rotation.set(1.1, 0.32 * side, -0.18 * side)
    fitArm(limb, torso, 0.28, 0.79)
  }
}
