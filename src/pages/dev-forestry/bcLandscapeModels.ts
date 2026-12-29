/**
 * Procedural BC landscape, disturbance, understory and cutblock-regeneration models for
 * SmartImposter's CPU baker (`scripts/forestry/smartimposter-models.ts`).
 *
 * Every mesh is deterministic, normalized Z-up with its foot on z = 0 and unit height (z in [0, 1],
 * horizontal extent normalized so the baker's `width` and `height` set its physical metres).
 * Free of DOM and network access; zero third-party assets.
 */

import { CONE_BASE_DIAMETER, mulberry32, type ForestMesh } from './forest'
import { debrisMesh, snagMesh } from './harvestedGround'
import { drawingPalette } from './impostor'
import { bakedTreeMesh } from './impostorBake'
import { detailedTreeMesh } from './treeGeometry'
import { sprayCellUv, type SprayKind } from '../../lib/trees/treeSprays'

/** SmartImposter SIPL plant kind (mirrors desktop `catalog.rs::Kind`). */
export type SmartImposterPlantKind = 0 | 1 | 2 | 3 | 4

export type SmartImposterModel = {
  id: string
  /** 0 tree, 1 shrub, 2 plant, 3 grass, 4 rock / solid deadwood. */
  kind: SmartImposterPlantKind
  /** Physical reference height in metres. */
  height: number
  /** Physical reference crown / footprint width in metres. */
  width: number
  /** Draw distance in metres (0 = unlimited). */
  cull: number
  /** Near-mesh <-> impostor LOD distance multiplier. */
  lodScale: number
  /** Impostor texel size multiplier (wide low grass patches use > 1). */
  texelScale?: number
  /** Per-frame baked atlas resolution (64 for trees, 32 for compact ground/understory assets). */
  atlasResolution?: 32 | 64
  /** True for opaque non-foliage scans/props (rocks, snags, stumps, logs, debris). */
  solid?: boolean
  /** Alpha cutoff for spray cards (default 0.45). */
  alphaCut?: number
  positions: number[]
  normals: number[]
  bark: number[]
  uvs?: number[]
  indices: number[]
  palette: { foliage: [number, number, number]; bark: [number, number, number] }
}

const rgb = (r: number, g: number, b: number): [number, number, number] => [r / 255, g / 255, b / 255]

type Builder = {
  positions: number[]
  normals: number[]
  bark: number[]
  uvs: number[]
  indices: number[]
  textured: boolean
}

function makeBuilder(textured: boolean): Builder {
  return { positions: [], normals: [], bark: [], uvs: [], indices: [], textured }
}

function pushVertex(
  b: Builder,
  p: readonly [number, number, number],
  n: readonly [number, number, number],
  woody: number,
  u = -1,
  v = -1,
): number {
  const len = Math.hypot(n[0], n[1], n[2]) || 1
  b.positions.push(p[0], p[1], p[2])
  b.normals.push(n[0] / len, n[1] / len, n[2] / len)
  b.bark.push(woody)
  if (b.textured) b.uvs.push(u, v)
  return b.positions.length / 3 - 1
}

function addTube(
  b: Builder,
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  radiusA: number,
  radiusB: number,
  sides: number,
  woody = 1,
  capTop = false,
  capMaterial = woody,
) {
  const ax = to[0] - from[0]
  const ay = to[1] - from[1]
  const az = to[2] - from[2]
  const len = Math.hypot(ax, ay, az) || 1
  const wx = ax / len
  const wy = ay / len
  const wz = az / len
  const hx = Math.abs(wz) < 0.9 ? 0 : 1
  const hz = Math.abs(wz) < 0.9 ? 1 : 0
  let ux = wy * hz
  let uy = wz * hx - wx * hz
  let uz = -wy * hx
  const uLen = Math.hypot(ux, uy, uz) || 1
  ux /= uLen
  uy /= uLen
  uz /= uLen
  const vx = wy * uz - wz * uy
  const vy = wz * ux - wx * uz
  const vz = wx * uy - wy * ux
  const start = b.positions.length / 3
  for (let i = 0; i < sides; i += 1) {
    const angle = (i / sides) * Math.PI * 2
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const rx = c * ux + s * vx
    const ry = c * uy + s * vy
    const rz = c * uz + s * vz
    pushVertex(b, [from[0] + rx * radiusA, from[1] + ry * radiusA, from[2] + rz * radiusA], [rx, ry, rz], woody)
    pushVertex(b, [to[0] + rx * radiusB, to[1] + ry * radiusB, to[2] + rz * radiusB], [rx, ry, rz], woody)
  }
  for (let i = 0; i < sides; i += 1) {
    const a0 = start + i * 2
    const b0 = start + ((i + 1) % sides) * 2
    b.indices.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1)
  }
  if (capTop && radiusB > 0) {
    const mid = pushVertex(b, to, [wx, wy, wz], capMaterial)
    const ring: number[] = []
    for (let i = 0; i < sides; i += 1) {
      const angle = (i / sides) * Math.PI * 2
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      const rx = c * ux + s * vx
      const ry = c * uy + s * vy
      const rz = c * uz + s * vz
      ring.push(
        pushVertex(b, [to[0] + rx * radiusB, to[1] + ry * radiusB, to[2] + rz * radiusB], [wx, wy, wz], capMaterial),
      )
    }
    for (let i = 0; i < sides; i += 1) b.indices.push(mid, ring[i], ring[(i + 1) % sides])
  }
}

function addSprayQuad(
  b: Builder,
  corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ],
  normals: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ],
  uvBox: readonly [number, number, number, number],
  woody: readonly [number, number, number, number] = [0, 0, 0, 0],
) {
  const [u0, v0, u1, v1] = uvBox
  const tex: Array<[number, number]> = [
    [u0, v0],
    [u0, v1],
    [u1, v1],
    [u1, v0],
  ]
  const idx = corners.map((c, i) => pushVertex(b, c, normals[i], woody[i], tex[i][0], tex[i][1]))
  b.indices.push(idx[0], idx[1], idx[2], idx[0], idx[2], idx[3])
}

/** Normalize any raw mesh to unit height (z in [0, 1]) and unit horizontal diameter (x,y in [-0.5, 0.5]). */
function normalizeGeometry(
  positionsIn: ArrayLike<number>,
  normalsIn: ArrayLike<number>,
  barkIn: ArrayLike<number>,
  indicesIn: ArrayLike<number>,
  uvsIn?: ArrayLike<number>,
  horizontalDivisor?: number,
): Pick<SmartImposterModel, 'positions' | 'normals' | 'bark' | 'uvs' | 'indices'> {
  let minZ = Infinity
  let maxZ = -Infinity
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < positionsIn.length; i += 3) {
    minX = Math.min(minX, positionsIn[i])
    maxX = Math.max(maxX, positionsIn[i])
    minY = Math.min(minY, positionsIn[i + 1])
    maxY = Math.max(maxY, positionsIn[i + 1])
    minZ = Math.min(minZ, positionsIn[i + 2])
    maxZ = Math.max(maxZ, positionsIn[i + 2])
  }
  const cx = (minX + maxX) * 0.5
  const cy = (minY + maxY) * 0.5
  const spanXY = horizontalDivisor ?? (Math.max(maxX - minX, maxY - minY) || 1)
  const spanZ = maxZ - minZ || 1
  const positions = new Array<number>(positionsIn.length)
  const normals = new Array<number>(normalsIn.length)
  for (let i = 0; i < positionsIn.length; i += 3) {
    positions[i] = (positionsIn[i] - cx) / spanXY
    positions[i + 1] = (positionsIn[i + 1] - cy) / spanXY
    positions[i + 2] = (positionsIn[i + 2] - minZ) / spanZ
    const nx = normalsIn[i] * spanXY
    const ny = normalsIn[i + 1] * spanXY
    const nz = normalsIn[i + 2] * spanZ
    const len = Math.hypot(nx, ny, nz) || 1
    normals[i] = nx / len
    normals[i + 1] = ny / len
    normals[i + 2] = nz / len
  }
  return {
    positions,
    normals,
    bark: Array.from(barkIn),
    ...(uvsIn ? { uvs: Array.from(uvsIn) } : {}),
    indices: Array.from(indicesIn),
  }
}

function fromForestMesh(mesh: ForestMesh, horizontalDivisor?: number) {
  return normalizeGeometry(
    mesh.attributes.positions.value,
    mesh.attributes.normals.value,
    mesh.attributes.bark?.value ?? new Float32Array(mesh.attributes.positions.value.length / 3),
    mesh.indices.value,
    mesh.attributes.uvs?.value,
    horizontalDivisor,
  )
}

function fromBuilder(b: Builder, horizontalDivisor?: number) {
  return normalizeGeometry(b.positions, b.normals, b.bark, b.indices, b.textured ? b.uvs : undefined, horizontalDivisor)
}

/** Add a crossed pair of spray cards (same visual language as `detailedTreeMesh`). */
function addCrossedSpray(
  b: Builder,
  centre: readonly [number, number, number],
  direction: readonly [number, number, number],
  length: number,
  width: number,
  crownCentre: readonly [number, number, number],
  uvBox: readonly [number, number, number, number],
) {
  const dl = Math.hypot(direction[0], direction[1], direction[2]) || 1
  const d: [number, number, number] = [direction[0] / dl, direction[1] / dl, direction[2] / dl]
  const sx0 = Math.abs(d[2]) < 0.95 ? -d[1] : 1
  const sy0 = Math.abs(d[2]) < 0.95 ? d[0] : 0
  const sl = Math.hypot(sx0, sy0) || 1
  const s: [number, number, number] = [sx0 / sl, sy0 / sl, 0]
  const up: [number, number, number] = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]]
  const outward = (p: readonly [number, number, number]): [number, number, number] => {
    const rx = p[0] - crownCentre[0]
    const ry = p[1] - crownCentre[1]
    const rz = (p[2] - crownCentre[2]) * 0.65 + 0.18
    const rl = Math.hypot(rx, ry, rz) || 1
    return [rx / rl, ry / rl, rz / rl]
  }
  const back: [number, number, number] = [
    centre[0] - d[0] * length * 0.45,
    centre[1] - d[1] * length * 0.45,
    centre[2] - d[2] * length * 0.45,
  ]
  const tip: [number, number, number] = [
    centre[0] + d[0] * length,
    centre[1] + d[1] * length,
    centre[2] + d[2] * length,
  ]
  for (const [across, span] of [
    [s, width],
    [up, width * 0.65],
  ] as const) {
    const c0: [number, number, number] = [
      back[0] - across[0] * span,
      back[1] - across[1] * span,
      back[2] - across[2] * span,
    ]
    const c1: [number, number, number] = [
      back[0] + across[0] * span,
      back[1] + across[1] * span,
      back[2] + across[2] * span,
    ]
    const c2: [number, number, number] = [
      tip[0] + across[0] * span,
      tip[1] + across[1] * span,
      tip[2] + across[2] * span,
    ]
    const c3: [number, number, number] = [
      tip[0] - across[0] * span,
      tip[1] - across[1] * span,
      tip[2] - across[2] * span,
    ]
    addSprayQuad(b, [c0, c1, c2, c3], [outward(c0), outward(c1), outward(c2), outward(c3)], uvBox)
  }
}

/** Root flare, broken bark rim and a separate, lighter saw face. */
function buildCutStump(): Builder {
  const b = makeBuilder(false)
  const sides = 18
  const random = mulberry32(713)
  const centre = pushVertex(b, [0, 0, 1], [0, 0, 1], 0.25)
  for (let i = 0; i < sides; i++) {
    const angle = (i * Math.PI * 2) / sides
    const x = Math.cos(angle)
    const y = Math.sin(angle)
    const root = i % 3 === 0 ? 0.49 : 0.34 + random() * 0.06
    const trunk = 0.285 + random() * 0.028
    const bark = 0.84 + random() * 0.16
    pushVertex(b, [x * root, y * root, 0], [x, y, 2 * (root - trunk)], bark)
    pushVertex(b, [x * trunk * 1.05, y * trunk * 1.05, 0.43], [x, y, 0.1], bark)
    pushVertex(b, [x * trunk, y * trunk, 1], [x, y, 0], bark)
    pushVertex(b, [x * trunk, y * trunk, 1], [0, 0, 1], 0.96)
    pushVertex(b, [x * trunk * 0.86, y * trunk * 0.86, 1], [0, 0, 1], 0.04)
  }
  for (let i = 0; i < sides; i++) {
    const a = 1 + 5 * i
    const next = 1 + 5 * ((i + 1) % sides)
    for (const k of [0, 1, 3]) {
      b.indices.push(a + k, next + k, a + k + 1, a + k + 1, next + k, next + k + 1)
    }
    b.indices.push(centre, a + 4, next + 4)
  }
  return b
}

/** Upright tapered limbed log (laid flat along any heading/slope via SISC v2 `tilted`). */
function buildUprightLog(): Builder {
  const b = makeBuilder(false)
  addTube(b, [0, 0, 0], [0, 0, 0.55], 0.5, 0.44, 8, 1, false)
  addTube(b, [0, 0, 0.55], [0, 0, 1], 0.44, 0.36, 8, 1, true, 0.1)
  // Bottom cap
  const mid = pushVertex(b, [0, 0, 0], [0, 0, -1], 0.18)
  const ring: number[] = []
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2
    ring.push(pushVertex(b, [Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0], [0, 0, -1], 0.08))
  }
  for (let i = 0; i < 8; i += 1) b.indices.push(mid, ring[(i + 1) % 8], ring[i])
  return b
}

/** Charred wildfire snag: tapered blackened trunk, splintered top, broken uneven branch stubs. */
function buildCharredSnag(seed = 71): Builder {
  const b = makeBuilder(false)
  const random = mulberry32(seed * 2_654_435_761)
  const leanX = (random() - 0.5) * 0.04
  const leanY = (random() - 0.5) * 0.04
  const segs = 5
  let prev: [number, number, number] = [0, 0, 0]
  let prevR = 0.068
  for (let s = 1; s <= segs; s += 1) {
    const t = s / segs
    const next: [number, number, number] = [
      leanX * t + (random() - 0.5) * 0.014 * t,
      leanY * t + (random() - 0.5) * 0.014 * t,
      t * 0.94,
    ]
    const nextR = 0.068 * (1 - 0.65 * t)
    addTube(b, prev, next, prevR, nextR, 7, 1, s === segs)
    prev = next
    prevR = nextR
  }
  // Jagged broken apex splinters
  for (let k = 0; k < 3; k += 1) {
    const a = (k / 3) * Math.PI * 2 + random() * 0.6
    const offR = prevR * 0.55
    addTube(
      b,
      [prev[0] + Math.cos(a) * offR, prev[1] + Math.sin(a) * offR, prev[2] - 0.02],
      [
        prev[0] + Math.cos(a) * offR * 0.3,
        prev[1] + Math.sin(a) * offR * 0.3,
        0.96 + (k === 0 ? 0.04 : random() * 0.03),
      ],
      prevR * 0.42,
      0.004,
      4,
      1,
      true,
    )
  }
  // Broken dead branch stubs along upper 70%
  for (let i = 0; i < 11; i += 1) {
    const z = 0.28 + (i / 10) * 0.62 + (random() - 0.5) * 0.04
    const angle = i * 2.39996 + random() * 0.5
    const reach = (0.14 + 0.28 * (1 - z * 0.7)) * (0.65 + random() * 0.7)
    const drop = -0.05 + (random() - 0.4) * 0.07
    const base: [number, number, number] = [leanX * z, leanY * z, z]
    const tip: [number, number, number] = [
      base[0] + Math.cos(angle) * reach,
      base[1] + Math.sin(angle) * reach,
      Math.max(0.05, z + drop),
    ]
    addTube(b, base, tip, 0.016 * (1 - z * 0.4), 0.005, 4, 1, true)
    if (random() < 0.5) {
      const subAngle = angle + (random() < 0.5 ? 0.6 : -0.6)
      const mid: [number, number, number] = [
        (base[0] + tip[0]) * 0.55,
        (base[1] + tip[1]) * 0.55,
        (base[2] + tip[2]) * 0.55,
      ]
      const subTip: [number, number, number] = [
        mid[0] + Math.cos(subAngle) * reach * 0.45,
        mid[1] + Math.sin(subAngle) * reach * 0.45,
        mid[2] - 0.02,
      ]
      addTube(b, mid, subTip, 0.008, 0.003, 3, 1, true)
    }
  }
  return b
}

/** Uprooted windthrow spruce with an exposed circular root wad at z = 0. */
function buildWindthrow(): ForestMesh {
  const base = bakedTreeMesh('spruce', 0)
  const b = makeBuilder(true)
  const p = base.attributes.positions.value
  const n = base.attributes.normals.value
  const bark = base.attributes.bark!.value
  const uvs = base.attributes.uvs!.value
  for (let i = 0; i < p.length / 3; i += 1) {
    pushVertex(
      b,
      [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]],
      [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]],
      bark[i],
      uvs[i * 2],
      uvs[i * 2 + 1],
    )
  }
  for (const idx of base.indices.value) b.indices.push(idx)
  // Exposed soil/root wad disc at the base (z = 0..0.06) + radiating snapped roots
  const random = mulberry32(0x7007)
  addTube(b, [0, 0, 0], [0, 0, 0.055], 0.24, 0.16, 10, 1, true)
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * Math.PI * 2 + random() * 0.4
    const r = 0.22 + random() * 0.14
    addTube(
      b,
      [Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0.03],
      [Math.cos(a) * r, Math.sin(a) * r, 0.01 + random() * 0.05],
      0.024,
      0.007,
      4,
      1,
      true,
    )
  }
  return {
    attributes: {
      positions: { size: 3, value: new Float32Array(b.positions) },
      normals: { size: 3, value: new Float32Array(b.normals) },
      bark: { size: 1, value: new Float32Array(b.bark) },
      uvs: { size: 2, value: new Float32Array(b.uvs) },
    },
    indices: { size: 1, value: new Uint16Array(b.indices) },
  }
}

/** Low dome shrub (salal or huckleberry). */
function buildDomeShrub(options: {
  seed: number
  stems: number
  masses: number
  baseZ: number
  cardLength: number
  cardWidth: number
  spray: SprayKind
}): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(options.seed)
  const uvBox = sprayCellUv(options.spray)
  for (let i = 0; i < options.stems; i += 1) {
    const a = (i / options.stems) * Math.PI * 2 + random() * 0.7
    const reach = 0.2 + random() * 0.22
    addTube(b, [0, 0, 0], [Math.cos(a) * reach, Math.sin(a) * reach, 0.35 + random() * 0.28], 0.018, 0.007, 4, 1)
  }
  const centre: [number, number, number] = [0, 0, options.baseZ + (1 - options.baseZ) * 0.48]
  for (let i = 0; i < options.masses; i += 1) {
    const theta = random() * Math.PI * 2
    const u = random()
    const zNorm = Math.pow(u, 0.65)
    const ringR = Math.sin(zNorm * Math.PI * 0.85 + 0.15) * (0.3 + 0.22 * random())
    const z = options.baseZ + (1 - options.baseZ) * (0.1 + 0.88 * (1 - zNorm * 0.9))
    const p: [number, number, number] = [Math.cos(theta) * ringR, Math.sin(theta) * ringR, z]
    const dir: [number, number, number] = [
      Math.cos(theta + (random() - 0.5) * 0.8),
      Math.sin(theta + (random() - 0.5) * 0.8),
      0.25 + random() * 0.4,
    ]
    addCrossedSpray(
      b,
      p,
      dir,
      options.cardLength * (0.8 + random() * 0.4),
      options.cardWidth * (0.8 + random() * 0.4),
      centre,
      uvBox,
    )
  }
  return b
}

/** Devil's club: prickly pale-tan stalks topped with wide horizontal umbrella leaves. */
function buildDevilsClub(seed = 409): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(seed)
  const uvBox = sprayCellUv('cottonwood')
  const stalks = 4
  for (let s = 0; s < stalks; s += 1) {
    const a = (s / stalks) * Math.PI * 2 + random() * 0.5
    const baseR = 0.04 + random() * 0.06
    const tipR = 0.16 + random() * 0.14
    const h = 0.68 + random() * 0.28
    const from: [number, number, number] = [Math.cos(a) * baseR, Math.sin(a) * baseR, 0]
    const to: [number, number, number] = [Math.cos(a) * tipR, Math.sin(a) * tipR, h]
    addTube(b, from, to, 0.022, 0.013, 5, 1, true)
    // 5 wide umbrella leaves radiating horizontally off the stalk's upper third
    for (let k = 0; k < 5; k += 1) {
      const la = a + (k / 5) * Math.PI * 2 + random() * 0.35
      const lz = h * (0.62 + (k / 5) * 0.36)
      const lx = from[0] + (to[0] - from[0]) * (lz / h)
      const ly = from[1] + (to[1] - from[1]) * (lz / h)
      const reach = 0.24 + random() * 0.12
      const halfW = 0.15 + random() * 0.05
      const dx = Math.cos(la)
      const dy = Math.sin(la)
      const sx = -dy
      const sy = dx
      const drop = -0.05 - random() * 0.05
      const c0: [number, number, number] = [lx - sx * halfW * 0.6, ly - sy * halfW * 0.6, lz]
      const c1: [number, number, number] = [lx + sx * halfW * 0.6, ly + sy * halfW * 0.6, lz]
      const c2: [number, number, number] = [lx + dx * reach + sx * halfW, ly + dy * reach + sy * halfW, lz + drop]
      const c3: [number, number, number] = [lx + dx * reach - sx * halfW, ly + dy * reach - sy * halfW, lz + drop]
      const nUp: [number, number, number] = [dx * 0.25, dy * 0.25, 0.96]
      addSprayQuad(b, [c0, c1, c2, c3], [nUp, nUp, nUp, nUp], uvBox)
    }
  }
  return b
}

/** Arching fern frond rosette (sword fern = tight fountain; bracken = taller triangular canopy). */
function buildFern(kind: 'sword' | 'bracken', seed: number): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(seed)
  const uvBox = sprayCellUv('fern')
  const [u0, v0, u1, v1] = uvBox
  const fronds = kind === 'sword' ? 14 : 9
  for (let i = 0; i < fronds; i += 1) {
    const angle = (i / fronds) * Math.PI * 2 + (random() - 0.5) * 0.35
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const sx = -dy
    const sy = dx
    const reach = (kind === 'sword' ? 0.44 : 0.48) * (0.78 + random() * 0.3)
    const peak = (kind === 'sword' ? 0.78 : 0.94) * (0.78 + random() * 0.28)
    const halfW = (kind === 'sword' ? 0.13 : 0.24) * (0.85 + random() * 0.3)
    const segs = 5
    const twist = (random() - 0.5) * 0.74
    const droop = random() * 0.22
    if (kind === 'bracken') {
      // Bare lower stipe rising to the angled umbrella frond
      addTube(b, [dx * 0.03, dy * 0.03, 0], [dx * 0.1, dy * 0.1, peak * 0.62], 0.012, 0.008, 4, 1)
    }
    const ringPoint = (t: number): [number, number, number] => {
      if (kind === 'sword') {
        const r = 0.04 + reach * t
        const z = Math.sin(t * Math.PI * 0.78) * peak - droop * t * t + (1 - t) * 0.06
        return [dx * r, dy * r, Math.max(0.02, z)]
      }
      const r = 0.08 + reach * t
      const z = peak * (0.6 + 0.4 * Math.sin(t * Math.PI * 0.65) - (0.12 + droop) * t * t)
      return [dx * r, dy * r, Math.max(0.15, z)]
    }
    // Curve the frond and roll the edges about its midrib. Vary twist
    // per frond, keeping adjoining sections on the same edge and UV.
    const edge = (t: number, side: number): [number, number, number] => {
      const [x, y, z] = ringPoint(t)
      const width = halfW * (0.14 + 0.86 * Math.sin(Math.PI * t))
      return [x + sx * side * width, y + sy * side * width, z + width * side * t * twist]
    }
    for (let s = 0; s < segs; s += 1) {
      const t0 = s / segs
      const t1 = (s + 1) / segs
      const p0 = ringPoint(t0)
      const p1 = ringPoint(t1)
      const rise = ((p0[2] - p1[2]) * segs) / reach
      const roll = (twist * (t0 + t1)) / 2
      const nrm: [number, number, number] = [dx * rise - sx * roll, dy * rise - sy * roll, 1]
      addSprayQuad(
        b,
        [edge(t0, -1), edge(t0, 1), edge(t1, 1), edge(t1, -1)],
        [nrm, nrm, nrm, nrm],
        [u0 + (u1 - u0) * t0, v0, u0 + (u1 - u0) * t1, v1],
      )
    }
  }
  return b
}

/** Fireweed clump: crossed vertical stalks, lower green foliage (`bark = 0`), upper magenta spikes (`bark = 1`). */
function buildFireweed(seed = 517): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(seed)
  const [u0, v0, u1, v1] = sprayCellUv('fireweed')
  const split = 0.56
  const uMid = u0 + (u1 - u0) * split
  const stalks = 8
  for (let i = 0; i < stalks; i += 1) {
    const a = (i / stalks) * Math.PI * 2 + random() * 0.5
    const r = i === 0 ? 0 : 0.1 + random() * 0.22
    const cx = Math.cos(a) * r
    const cy = Math.sin(a) * r
    const h = 0.72 + (i === 0 ? 0.28 : random() * 0.26)
    const halfW = 0.16 + random() * 0.06
    const leanX = Math.cos(a) * (0.04 + random() * 0.05)
    const leanY = Math.sin(a) * (0.04 + random() * 0.05)
    // Two crossed vertical planes per stalk, split into lower green and upper magenta segments
    for (let plane = 0; plane < 2; plane += 1) {
      const pa = a + plane * (Math.PI * 0.5) + random() * 0.2
      const sx = Math.cos(pa) * halfW
      const sy = Math.sin(pa) * halfW
      const mx = cx + leanX * split
      const my = cy + leanY * split
      const mz = h * split
      const tx = cx + leanX
      const ty = cy + leanY
      const nSide: [number, number, number] = [-Math.sin(pa) * 0.5, Math.cos(pa) * 0.5, 0.86]
      // Lower green leaf half (`bark = 0`)
      addSprayQuad(
        b,
        [
          [cx - sx, cy - sy, 0],
          [cx + sx, cy + sy, 0],
          [mx + sx, my + sy, mz],
          [mx - sx, my - sy, mz],
        ],
        [nSide, nSide, nSide, nSide],
        [u0, v0, uMid, v1],
        [0, 0, 0, 0],
      )
      // Upper magenta blossom spike (`bark = 1` -> palette.bark magenta)
      addSprayQuad(
        b,
        [
          [mx - sx, my - sy, mz],
          [mx + sx, my + sy, mz],
          [tx + sx, ty + sy, h],
          [tx - sx, ty - sy, h],
        ],
        [nSide, nSide, nSide, nSide],
        [uMid, v0, u1, v1],
        [1, 1, 1, 1],
      )
    }
  }
  return b
}

/** Multi-clump sedge / meadow grass patch (mirrors desktop `grass_to_mtree.py` patch layout). */
function buildSedgePatch(seed = 613): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(seed)
  const uvBox = sprayCellUv('sedge')
  const tufts = 14
  for (let i = 0; i < tufts; i += 1) {
    // Jittered disc distribution so overlapping patches blend into a continuous sward
    const a = i * 2.399963 + (random() - 0.5) * 0.4
    const r = Math.sqrt((i + 0.5) / tufts) * 0.44
    const cx = Math.cos(a) * r
    const cy = Math.sin(a) * r
    const h = 0.65 + random() * 0.35
    const halfW = 0.16 + random() * 0.08
    const paleTip = random() < 0.25 ? 0.35 : 0.08
    for (let plane = 0; plane < 3; plane += 1) {
      const pa = a + (plane * Math.PI) / 3 + random() * 0.25
      const sx = Math.cos(pa) * halfW
      const sy = Math.sin(pa) * halfW
      const flareX = -Math.sin(pa) * halfW * 0.28
      const flareY = Math.cos(pa) * halfW * 0.28
      // Upward-biased grass normals so blades light like a continuous canopy rather than flat cards
      const nBase: [number, number, number] = [0, 0, 1]
      const nTip: [number, number, number] = [flareX * 1.4, flareY * 1.4, 0.85]
      addSprayQuad(
        b,
        [
          [cx - sx, cy - sy, 0],
          [cx + sx, cy + sy, 0],
          [cx + sx + flareX, cy + sy + flareY, h],
          [cx - sx + flareX, cy - sy + flareY, h],
        ],
        [nBase, nBase, nTip, nTip],
        uvBox,
        [0, 0, paleTip, paleTip],
      )
    }
  }
  return b
}

/**
 * A wide, low patch of grass tufts that tiles into a continuous carpet: many narrow crossed blade
 * cards of uneven height, leaning a little outward, with `tipShare` of the tufts cured pale at the tip
 * (`bark` = 1 draws the palette's second colour).
 */
function buildGrassPatch(seed: number, tufts: number, tipShare: number): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(seed)
  const uvBox = sprayCellUv('sedge')
  for (let i = 0; i < tufts; i += 1) {
    const a = i * 2.399963 + (random() - 0.5) * 0.6
    // Denser and taller at the middle, thinning and lower toward the rim, so neighbouring
    // patches run into each other rather than ending in a square-cut edge.
    const edge = Math.pow((i + random() * 0.8) / tufts, 0.62)
    const r = edge * 0.5
    const cx = Math.cos(a) * r
    const cy = Math.sin(a) * r
    const h = (0.5 + random() * 0.5) * (1 - 0.6 * edge * edge)
    const halfW = 0.07 + random() * 0.05
    const tip = random() < tipShare ? 0.85 : 0.15
    const lean = 0.25 + random() * 0.35
    const planes = 2 + (random() < 0.5 ? 1 : 0)
    for (let plane = 0; plane < planes; plane += 1) {
      const pa = a + (plane * Math.PI) / planes + random() * 0.4
      const sx = Math.cos(pa) * halfW
      const sy = Math.sin(pa) * halfW
      const leanX = Math.cos(a) * h * lean * 0.22
      const leanY = Math.sin(a) * h * lean * 0.22
      const nBase: [number, number, number] = [0, 0, 1]
      const nTip: [number, number, number] = [leanX * 2, leanY * 2, 0.85]
      addSprayQuad(
        b,
        [
          [cx - sx, cy - sy, 0],
          [cx + sx, cy + sy, 0],
          [cx + sx * 1.3 + leanX, cy + sy * 1.3 + leanY, h],
          [cx - sx * 1.3 + leanX, cy - sy * 1.3 + leanY, h],
        ],
        [nBase, nBase, nTip, nTip],
        uvBox,
        [0, 0, tip, tip],
      )
    }
  }
  return b
}

/** Compact 1–3 m planted conifer seedling branched all the way to z = 0.02. */
function buildConiferSeedling(seed = 733): Builder {
  const b = makeBuilder(true)
  const random = mulberry32(seed)
  const uvBox = sprayCellUv('bough')
  addTube(b, [0, 0, 0], [0, 0, 0.96], 0.036, 0.008, 6, 1)
  const centre: [number, number, number] = [0, 0, 0.42]
  const whorls = 7
  for (let w = 0; w < whorls; w += 1) {
    const t = w / (whorls - 1)
    const z = 0.05 + 0.84 * t
    const radius = 0.46 * Math.pow(1 - t * 0.82, 0.9)
    const branches = 5 + (w < 3 ? 1 : 0)
    const phase = random() * Math.PI * 2
    for (let k = 0; k < branches; k += 1) {
      const a = phase + (k / branches) * Math.PI * 2 + (random() - 0.5) * 0.4
      const len = radius * (0.8 + random() * 0.3)
      const tip: [number, number, number] = [Math.cos(a) * len, Math.sin(a) * len, Math.max(0.02, z + len * 0.14)]
      const base: [number, number, number] = [0, 0, z]
      addTube(b, base, tip, 0.011, 0.004, 3, 0.4)
      for (const along of [0.45, 0.82]) {
        const at: [number, number, number] = [
          base[0] + (tip[0] - base[0]) * along,
          base[1] + (tip[1] - base[1]) * along,
          base[2] + (tip[2] - base[2]) * along,
        ]
        addCrossedSpray(
          b,
          at,
          [tip[0], tip[1], tip[2] - z + 0.04],
          len * 0.52,
          Math.max(0.08, len * 0.38),
          centre,
          uvBox,
        )
      }
    }
  }
  // Bright fresh leader tip
  addCrossedSpray(b, [0, 0, 0.92], [0, 0, 1], 0.12, 0.075, centre, uvBox)
  return b
}

/** Displaced granite/basalt boulder cluster with subtle mossy tops (`bark` blended toward foliage moss). */
function buildBoulderCluster(seed = 829): Builder {
  const b = makeBuilder(false)
  const random = mulberry32(seed)
  const rocks: Array<{ cx: number; cy: number; rx: number; ry: number; rz: number }> = [
    { cx: 0, cy: 0, rx: 0.42, ry: 0.36, rz: 0.48 },
    { cx: 0.28, cy: 0.16, rx: 0.24, ry: 0.22, rz: 0.28 },
    { cx: -0.24, cy: -0.18, rx: 0.22, ry: 0.2, rz: 0.22 },
  ]
  for (const rock of rocks) {
    const phaseA = random() * Math.PI * 2
    const phaseB = random() * Math.PI * 2
    const phaseC = random() * Math.PI * 2
    const rings = 6
    const segs = 10
    const start = b.positions.length / 3
    for (let r = 0; r <= rings; r += 1) {
      const phi = (r / rings) * Math.PI * 0.82 // flat bottom seated on the ground
      for (let s = 0; s <= segs; s += 1) {
        const theta = (s / segs) * Math.PI * 2
        const nx = Math.sin(phi) * Math.cos(theta)
        const ny = Math.sin(phi) * Math.sin(theta)
        const nz = Math.cos(phi)
        const ridge =
          1 +
          0.16 * Math.sin(theta * 3 + phaseA + phi * 2) +
          0.1 * Math.cos(theta * 5 + phaseB - phi * 3) +
          0.08 * Math.sin(phi * 4 + phaseC)
        const px = rock.cx + nx * rock.rx * ridge
        const py = rock.cy + ny * rock.ry * ridge
        const pz = Math.max(0, (nz * 0.55 + 0.45) * rock.rz * 2 * ridge)
        // Moss grows on upper flatter faces (`bark = 0.35`), bare grey granite on steep sides (`bark = 1.0`).
        const moss = Math.max(0, Math.min(1, (nz - 0.5) * 2.2))
        pushVertex(b, [px, py, pz], [nx, ny, Math.max(0.05, nz)], 1 - moss * 0.55)
      }
    }
    for (let r = 0; r < rings; r += 1) {
      for (let s = 0; s < segs; s += 1) {
        const a = start + r * (segs + 1) + s
        const c = a + segs + 1
        b.indices.push(a, c, a + 1, a + 1, c, c + 1)
      }
    }
  }
  return b
}

/**
 * All 20 procedural BC disturbance, harvested-ground, understory, cutblock-regeneration, grass and
 * terrain-prop models ready for SmartImposter's CPU baker. New models go on the end.
 */
export function buildBcLandscapeModels(): SmartImposterModel[] {
  const pinePalette = drawingPalette('pine')
  const sprucePalette = drawingPalette('spruce')

  return [
    // --- Harvested ground, treated stems & disturbance states (9 models) ---
    {
      id: 'debris',
      kind: 4,
      height: 1.1,
      width: 4.0,
      cull: 320,
      lodScale: 0.35,
      atlasResolution: 32,
      solid: true,
      ...fromForestMesh(debrisMesh(1)),
      palette: { foliage: rgb(116, 94, 72), bark: rgb(118, 96, 76) },
    },
    {
      id: 'stump',
      kind: 4,
      height: 0.45,
      width: 0.45,
      cull: 220,
      lodScale: 0.25,
      atlasResolution: 32,
      solid: true,
      ...fromBuilder(buildCutStump()),
      palette: { foliage: rgb(207, 164, 112), bark: rgb(87, 67, 52) },
    },
    {
      id: 'log',
      kind: 4,
      height: 12.0,
      width: 0.42,
      cull: 340,
      lodScale: 0.45,
      atlasResolution: 32,
      solid: true,
      ...fromBuilder(buildUprightLog()),
      palette: { foliage: rgb(190, 147, 101), bark: rgb(101, 77, 57) },
    },
    {
      id: 'felled',
      kind: 0,
      height: 16.0,
      width: 4.5,
      cull: 550,
      lodScale: 0.7,
      atlasResolution: 32,
      ...fromForestMesh(bakedTreeMesh('spruce', 1), CONE_BASE_DIAMETER),
      palette: { foliage: rgb(88, 92, 54), bark: sprucePalette.bark },
    },
    {
      id: 'snag',
      kind: 4,
      height: 10.0,
      width: 1.4,
      cull: 900,
      lodScale: 0.75,
      atlasResolution: 32,
      solid: true,
      ...fromForestMesh(snagMesh()),
      palette: { foliage: rgb(146, 142, 134), bark: rgb(146, 142, 134) },
    },
    {
      id: 'burntSnag',
      kind: 4,
      height: 16.0,
      width: 2.2,
      cull: 2000,
      lodScale: 0.9,
      atlasResolution: 32,
      solid: true,
      ...fromBuilder(buildCharredSnag(71)),
      palette: { foliage: rgb(46, 42, 46), bark: rgb(42, 38, 42) },
    },
    {
      id: 'mpbRedPine',
      kind: 0,
      height: 16.0,
      width: 5.5,
      cull: 0,
      lodScale: 1,
      alphaCut: 0.52,
      atlasResolution: 64,
      ...fromForestMesh(bakedTreeMesh('pine', 0), CONE_BASE_DIAMETER),
      palette: { foliage: rgb(156, 72, 44), bark: pinePalette.bark },
    },
    {
      id: 'mpbGreyPine',
      kind: 4,
      height: 16.0,
      width: 5.0,
      cull: 2200,
      lodScale: 0.9,
      atlasResolution: 32,
      solid: true,
      ...fromForestMesh(detailedTreeMesh('pine', 1, 'solid', { bare: true }), CONE_BASE_DIAMETER),
      palette: { foliage: rgb(132, 130, 124), bark: rgb(132, 130, 124) },
    },
    {
      id: 'windthrow',
      kind: 0,
      height: 16.0,
      width: 5.5,
      cull: 600,
      lodScale: 0.85,
      atlasResolution: 32,
      ...fromForestMesh(buildWindthrow(), CONE_BASE_DIAMETER),
      palette: { foliage: rgb(62, 86, 56), bark: rgb(104, 84, 66) },
    },

    // --- BC understory, shrubs, cutblock regeneration & boulders (9 models) ---
    {
      id: 'salal',
      kind: 1,
      height: 1.0,
      width: 1.5,
      cull: 260,
      lodScale: 0.28,
      atlasResolution: 32,
      ...fromBuilder(
        buildDomeShrub({
          seed: 109,
          stems: 5,
          masses: 44,
          baseZ: 0.04,
          cardLength: 0.24,
          cardWidth: 0.16,
          spray: 'leaf',
        }),
      ),
      palette: { foliage: rgb(48, 82, 46), bark: rgb(86, 72, 58) },
    },
    {
      id: 'huckleberry',
      kind: 1,
      height: 1.1,
      width: 1.3,
      cull: 280,
      lodScale: 0.28,
      atlasResolution: 32,
      ...fromBuilder(
        buildDomeShrub({
          seed: 211,
          stems: 6,
          masses: 34,
          baseZ: 0.14,
          cardLength: 0.22,
          cardWidth: 0.14,
          spray: 'leaf',
        }),
      ),
      palette: { foliage: rgb(84, 122, 54), bark: rgb(102, 86, 72) },
    },
    {
      id: 'devilsClub',
      kind: 1,
      height: 1.8,
      width: 1.8,
      cull: 280,
      lodScale: 0.32,
      atlasResolution: 32,
      ...fromBuilder(buildDevilsClub(409)),
      palette: { foliage: rgb(92, 134, 56), bark: rgb(152, 138, 108) },
    },
    {
      id: 'swordFern',
      kind: 2,
      height: 0.95,
      width: 1.25,
      cull: 220,
      lodScale: 0.28,
      atlasResolution: 32,
      ...fromBuilder(buildFern('sword', 307)),
      palette: { foliage: rgb(52, 92, 48), bark: rgb(76, 68, 52) },
    },
    {
      id: 'brackenFern',
      kind: 2,
      height: 1.3,
      width: 1.5,
      cull: 260,
      lodScale: 0.32,
      atlasResolution: 32,
      ...fromBuilder(buildFern('bracken', 313)),
      palette: { foliage: rgb(94, 124, 54), bark: rgb(102, 88, 62) },
    },
    {
      id: 'fireweed',
      kind: 2,
      height: 1.5,
      width: 0.9,
      cull: 320,
      lodScale: 0.35,
      atlasResolution: 32,
      ...fromBuilder(buildFireweed(517)),
      // Lower foliage uses `bark = 0` (green), upper flower spike uses `bark = 1` (magenta-pink).
      palette: { foliage: rgb(72, 114, 52), bark: rgb(184, 62, 134) },
    },
    {
      id: 'sedgeGrass',
      kind: 3,
      height: 0.75,
      width: 2.6,
      cull: 280,
      lodScale: 0.4,
      texelScale: 1.6,
      atlasResolution: 32,
      ...fromBuilder(buildSedgePatch(613)),
      palette: { foliage: rgb(102, 118, 62), bark: rgb(222, 218, 204) },
    },
    {
      id: 'coniferSeedling',
      kind: 1,
      height: 2.0,
      width: 1.2,
      cull: 420,
      lodScale: 0.35,
      atlasResolution: 32,
      ...fromBuilder(buildConiferSeedling(733)),
      palette: { foliage: rgb(74, 118, 62), bark: rgb(96, 78, 62) },
    },
    {
      id: 'boulder',
      kind: 4,
      height: 1.2,
      width: 2.0,
      cull: 420,
      lodScale: 0.4,
      atlasResolution: 32,
      solid: true,
      ...fromBuilder(buildBoulderCluster(829)),
      palette: { foliage: rgb(78, 96, 62), bark: rgb(128, 126, 122) },
    },

    // --- Grass carpets (2 models): the Interior's bunchgrass, cured at the tips, and a green meadow ---
    {
      id: 'dryGrass',
      kind: 3,
      height: 0.55,
      width: 3.0,
      cull: 260,
      lodScale: 0.4,
      texelScale: 1.6,
      atlasResolution: 32,
      ...fromBuilder(buildGrassPatch(1009, 34, 0.55)),
      palette: { foliage: rgb(132, 136, 76), bark: rgb(204, 186, 128) },
    },
    {
      id: 'meadowGrass',
      kind: 3,
      height: 0.6,
      width: 3.0,
      cull: 260,
      lodScale: 0.4,
      texelScale: 1.6,
      atlasResolution: 32,
      ...fromBuilder(buildGrassPatch(1013, 34, 0.12)),
      palette: { foliage: rgb(78, 110, 52), bark: rgb(152, 150, 98) },
    },
  ]
}
