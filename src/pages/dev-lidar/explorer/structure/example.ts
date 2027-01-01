import { FORMAT, type Cylinder, type Mesh, type XYZ } from './model'
import { rings } from './geometry'

const round = (n: number) => Math.round(n * 10000) / 10000
const move = ([x, y, z]: XYZ, azimuth: number, reach: number, rise: number): XYZ => [
  round(x + Math.cos(azimuth) * reach),
  round(y + Math.sin(azimuth) * reach),
  round(z + rise),
]

/** Entirely invented geometry for learning the controls. No cloud or plot contributes any coordinates. */
function teachingTree(id: string, foot: XYZ, height: number, thickness: number, width: number, phase: number) {
  const cylinders: Cylinder[] = []
  const mesh: Mesh = { vertices: [], faces: [] }
  function add(parent: Cylinder | null, to: XYZ, r: number) {
    const c: Cylinder = {
      id: String(cylinders.length + 1),
      parent: parent?.id ?? null,
      start: parent?.end ?? foot,
      end: to,
      radius: round(r),
    }
    cylinders.push(c)
    // The example mesh has tapered ends, while the QSM stores constant radii.
    const sides = 7
    const { start, end } = rings(c, sides, r * 0.69)
    const k = mesh.vertices.length
    for (const p of [...start, ...end, c.start, c.end]) mesh.vertices.push([round(p[0]), round(p[1]), round(p[2])])
    for (let i = 0; i < sides; i++) {
      const a = k + i,
        b = k + ((i + 1) % sides)
      mesh.faces.push(
        [a, b, a + sides],
        [b, b + sides, a + sides],
        [k + sides * 2, b, a],
        [k + sides * 2 + 1, a + sides, b + sides],
      )
    }
    return c
  }
  let stem: Cylinder | null = null
  for (let i = 1; i <= 14; i++) {
    const t = i / 14
    const p = move(foot, phase + 0.1 * i, 0.32 * t + 0.04 * Math.sin(i), height * t)
    stem = add(stem, p, thickness * (1.08 - t * 0.96))
    if (i < 4 || i === 14) continue
    for (let j = 0; j < 2; j++) {
      const a = phase + i * 2.4 + j * 2.82
      const reach = width * (0.84 + 0.15 * Math.sin(i * 4 + j)) * Math.pow(Math.sin((t - 0.15) * Math.PI), 0.72)
      const lift = (1 - t) * height * (0.16 + 0.11 * Math.cos(phase + j)) + 0.42
      const r = thickness * (0.43 - 0.21 * t)
      const base = add(stem, move(p, a, reach * 0.36, lift * 0.24), r)
      const fork = add(base, move(base.end, a - 0.13, reach * 0.34, lift * 0.34), r * 0.72)
      add(fork, move(fork.end, a + 0.2, reach * 0.3, lift * 0.42), r * 0.37)
      for (const side of [-1, 1]) {
        const spur = add(base, move(base.end, a + 0.8 * side, reach * 0.29, lift * 0.31), r * 0.5)
        add(spur, move(spur.end, a + 0.45 * side, reach * 0.23, lift * 0.29), r * 0.23)
        add(fork, move(fork.end, a + 0.93 * side, reach * 0.23, lift * 0.32), r * 0.28)
      }
    }
  }
  return { id, cylinders, mesh, metrics: { dbhCm: round(thickness * 183), crownRadius: width } }
}

export function exampleModel() {
  return {
    format: FORMAT,
    units: 'm',
    source: 'Synthetic teaching trees',
    synthetic: true,
    trees: [
      teachingTree('A01', [-5.7, 0.4, 0], 9.1, 0.21, 2.8, 1.9),
      teachingTree('A02', [0, -0.2, 0], 12.6, 0.31, 3.5, 0.3),
      teachingTree('A03', [5.7, 0.4, 0], 8.0, 0.19, 2.5, 2.8),
    ],
  }
}
