import type { Energy } from '../model'

export type Turbine = Energy['turbines'][number]
type Size = Pick<Turbine, 'hub' | 'rotor'>
export function dimensions({ hub, rotor }: Size) {
  const radius = rotor / 2
  if (!Number.isFinite(hub) || !Number.isFinite(radius) || radius <= 0 || hub <= radius) return null
  return { hub, radius, top: hub + radius, area: Math.PI * radius * radius }
}
type Dimensions = NonNullable<ReturnType<typeof dimensions>>
type Vertex = [number, number, number]
type Quad = [Vertex, Vertex, Vertex, Vertex]
const radians = Math.PI / 180
const shaft = 5

// Model space in metres. Y is up and Z points along the rotor axis.
// Only hub elevation and tip radius come from the NRCan record. The taper,
// housing, shaft offset and twisted three-blade profile are schematic.
function ring(at: (cos: number, sin: number) => Vertex, count = 10) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i * 2 * Math.PI) / count
    return at(Math.cos(angle), Math.sin(angle))
  })
}

function loft(sections: Vertex[][]): Quad[] {
  return sections.slice(1).flatMap((b, i) => {
    const a = sections[i]
    return a.map<Quad>((p, j) => {
      const next = (j + 1) % a.length
      return [p, b[j], b[next], a[next]]
    })
  })
}

export function turbineMesh({ hub, radius }: Dimensions) {
  const tower = loft([ring((x, z) => [2.6 * x, 0, 2.6 * z]), ring((x, z) => [1.4 * x, hub, 1.4 * z])])
  const nacelle = loft(
    [
      [-9, 0],
      [-8, 2.3],
      [2, 2.3],
      [4, 1.6],
      [shaft, 2],
      [shaft + 2.4, 0],
    ].map(([z, r]) => ring((x, y) => [x * r, hub - y * r, z])),
  )
  // Each cross section is specified as a fraction of the radius. The final
  // section collapses to one point exactly on the measured tip circle.
  const blade = loft(
    [
      [0, 0.023, 0, 48],
      [0.15, 0.033, 0, 30],
      [0.29, 0.048, 0.013, 21],
      [0.68, 0.026, 0.015, 10],
      [0.94, 0.009, 0, 4],
      [1, 0, 0, 0],
    ].map(([span, width, sweep, twist]) => {
      const s = Math.sin(twist * radians)
      const c = Math.cos(twist * radians)
      return ring(
        (x, z) => [
          radius * (sweep + width * (x * c - z * s * 0.25)),
          span * radius,
          radius * width * (x * s + z * c * 0.25),
        ],
        6,
      )
    }),
  )
  return { hub, body: tower.concat(nacelle), blade }
}

/** An orthographic side orbit keeps the vertical ruler true at every angle.
 * Shade the visible faces of the solid directly, with no second WebGL context. */
export function projectTurbine(mesh: ReturnType<typeof turbineMesh>, yaw: number, phase: number) {
  const s = Math.sin(yaw * radians)
  const c = Math.cos(yaw * radians)
  const project = ([x, y, z]: Vertex): Vertex => [x * c + z * s, y, z * c - x * s]
  const faces: { points: string; depth: number; fill: string }[] = []
  const draw = (surface: Vertex[]) => {
    const [a, b, d, e] = surface
    // Cross the diagonals so a section tapered to a point also has a normal.
    const x = d[0] - a[0],
      y = d[1] - a[1],
      z = d[2] - a[2]
    const u = e[0] - b[0],
      v = e[1] - b[1],
      w = e[2] - b[2]
    const nz = x * v - y * u
    if (nz <= 0) return
    const nx = y * w - z * v
    const ny = z * u - x * w
    const light = (-nx + ny + nz) / (Math.sqrt(3) * Math.hypot(nx, ny, nz))
    faces.push({
      points: surface.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' '),
      depth: (a[2] + b[2] + d[2] + e[2]) / 4,
      fill: 'hsl(199 33% ' + Math.round(72 + 27 * light) + '%)',
    })
  }
  for (const face of mesh.body) draw(face.map(project))
  for (let i = 0; i < 3; i++) {
    const angle = (phase + 120 * i) * radians
    const sin = Math.sin(angle)
    const cos = Math.cos(angle)
    for (const face of mesh.blade) {
      draw(face.map(([x, y, z]) => project([x * cos + y * sin, mesh.hub + y * cos - x * sin, z + shaft])))
    }
  }
  return { faces: faces.sort((a, b) => a.depth - b.depth), centre: shaft * s, widthRatio: Math.abs(c) }
}
