// One TreeGen conifer as a SmartImposter model: Z up, its foot on 0, one unit high and about one unit across.
// Wood comes from a coarser level than the foliage, so that the crown keeps its shape on few triangles.
import { sprayCellUv, type SprayKind } from '../../src/lib/trees/treeSprays'

export type SurveyConifer = { species: string; age: number; seed: number; spray: SprayKind }
export type SurveyMesh = { positions: number[]; normals: number[]; bark: number[]; uvs: number[]; indices: number[] }

const WOOD_DETAIL = 0.02
const LEAF_DETAIL = 0.05
const round = (v: number, d: number) => Math.round(v * d) / d
type Triple = [number, number, number]

function turned([x, y, z]: Triple, [qx, qy, qz, qw]: number[]): Triple {
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx]
}

/** `treegen` is ProcThreeTree's `src/index.js`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function surveyConiferMesh(treegen: any, { species, age, seed, spray }: SurveyConifer): SurveyMesh {
  // Still air and full sun: TreeGen leans an ageing tree with the wind and towards one-sided light.
  const recipe = { species, seed, ...(age ? { growth: { age, wind: 0, sunlight: 100 } } : {}) }
  const grow = (detail: number) => treegen.createForestModel(recipe, { detail, resolution: 128, meshlets: false })
  const points: Triple[] = []
  const turns: Triple[] = []
  const bark: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const wood = grow(WOOD_DETAIL)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { attributes, index } = wood.children.find((child: any) => child.name === 'bark').geometry
  // TreeGen is Y up: east, up, south.
  for (let i = 0; i < attributes.position.count; i++) {
    const at = (a: typeof attributes.position): Triple => [a.getX(i), -a.getZ(i), a.getY(i)]
    points.push(at(attributes.position))
    turns.push(at(attributes.normal))
    bark.push(1)
    uvs.push(-1, -1)
  }
  for (const i of index.array) indices.push(i)
  wood.dispose()
  const leaves = grow(LEAF_DETAIL)
  const [u0, v0, u1, v1] = sprayCellUv(spray)
  for (const { position, quaternion, size } of treegen.getLeafTransforms(leaves)) {
    const first = points.length
    const [nx, ny, nz] = turned([0, 0, 1], quaternion)
    for (const [across, along] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const [x, y, z] = turned([(across - 0.5) * size[0] * 1.45, along * size[1] * 1.2, 0], quaternion)
      points.push([x + position[0], -(z + position[2]), y + position[1]])
      turns.push([nx, -nz, ny])
      bark.push(0)
      uvs.push(u0 + (u1 - u0) * along, v0 + (v1 - v0) * across)
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  leaves.dispose()
  let top = 0
  const reach: number[] = []
  points.forEach(([x, y, z], i) => {
    top = Math.max(top, z)
    if (!bark[i]) reach.push(Math.hypot(x, y))
  })
  const width = 2 * reach.sort((a, b) => a - b)[Math.floor(0.98 * reach.length)]
  return {
    positions: points.flatMap(([x, y, z]) => [
      round(x / width, 1e4),
      round(y / width, 1e4),
      round(Math.max(0, z) / top, 1e4),
    ]),
    // A surface squeezed one way has normals stretched the other.
    normals: turns.flatMap(([x, y, z]) => {
      const n = [x * width, y * width, z * top]
      const length = Math.hypot(...n) || 1
      return n.map((v) => round(v / length, 1e3))
    }),
    bark,
    uvs: uvs.map((v) => round(v, 1e5)),
    indices,
  }
}
