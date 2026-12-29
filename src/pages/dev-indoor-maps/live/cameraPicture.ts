/**
 * Made-up camera pictures. The floor's own drawing is seen from a camera in one of its hallways, with its cut walls
 * stretched to full height, a ceiling over it and simple figures walking along. No camera at UNBC is behind any of
 * it: this file reads the drawing, a time and a scenario, and nothing else.
 */
import { surface } from '../floorOverlay'
import { floorMesh } from '../floorMesh'
import type { FloorScene } from '../mapFloors'
import { chance, FIELD_OF_VIEW, type Minutes, type Sight } from './simulate'

/** The drawing cuts its walls and rooms at about 0.6 m. This makes them 2.6. */
const TALL = 4.4
const CEILING = 2.62
const EYE = 2.3
const DOWN = (13 * Math.PI) / 180

export interface Walker {
  x: number
  z: number
  /** The way they go, in the plan. */
  way: number
  /** Seconds into their steps. */
  step: number
  clothes: readonly [string, string]
}
const clothes = [
  ['#3f5873', '#2b2f36'],
  ['#8a4a3c', '#3a4250'],
  ['#4d6b52', '#54504a'],
  ['#c2b59b', '#2f3b4c'],
  ['#5c4a72', '#2b2b2b'],
] as const
const crew = ['#c9a227', '#2f2f2a'] as const

/** How many people are in a hallway: most between classes, none when it is shut or everyone has left. */
export function crowdAt(id: string, at: Minutes, empty: boolean, leaving: boolean, full: boolean) {
  if (leaving) return 8
  if (empty || at < 7 * 60 + 15 || at > 21 * 60 + 30) return 0
  const between = at % 60 >= 50 || at % 60 < 10
  const most = (between ? 5 : 2.4) * (full ? 1.7 : 1)
  return Math.round(most * (0.4 + 0.6 * chance('crowd', id, Math.floor(at / 10))))
}
/** Where they are at a moment. Those who leave all go one way and faster. */
export function walkersIn(
  id: string,
  { from, to }: Sight,
  count: number,
  seconds: number,
  { leaving = false, responders = false } = {},
): Walker[] {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1])
  const [dx, dz] = [(to[0] - from[0]) / long, (to[1] - from[1]) / long]
  // Clear of the camera itself, and no further than it shows.
  const reach = Math.max(2, Math.min(long, 34) - 3)
  return Array.from({ length: count }, (_, i) => {
    const pace = (leaving ? 1.9 : 1.05) + 0.45 * chance('pace', id, i)
    const gone = seconds * pace + chance('start', id, i) * reach * 2
    const turn = gone % (2 * reach)
    const back = leaving || turn >= reach
    const along = 3 + (leaving ? reach - (gone % reach) : back ? 2 * reach - turn : turn)
    const aside = (back ? -1 : 1) * (0.25 + 0.4 * chance('aside', id, i))
    return {
      x: from[0] + dx * along - dz * aside,
      z: from[1] + dz * along + dx * aside,
      way: Math.atan2(dz, dx) + (back ? Math.PI : 0),
      step: seconds * pace * 2.1 + i,
      clothes: responders ? crew : clothes[Math.floor(chance('clothes', id, i) * clothes.length)],
    }
  })
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/** One WebGL canvas that takes the pictures of a floor's cameras in turn. */
export function cameraStudio(canvas: HTMLCanvasElement, scene: FloorScene) {
  const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false })
  if (!gl) return undefined
  const { frame } = scene
  const mesh = floorMesh(scene, () => canvas)
  mesh.upload(gl)
  const unit = 1 / frame.metre

  function draw({ from, to }: Sight, walkers: readonly Walker[]) {
    const { width, height } = canvas
    // The floor under the camera is the zero that heights are stretched from.
    const base = surface(scene, from[0], from[1])
    const eye = frame.put(from[0], from[1], 0).map((v) => v * unit)
    const end = frame.put(to[0], to[1], 0).map((v) => v * unit)
    const long = Math.hypot(end[0] - eye[0], end[1] - eye[1])
    const [fx, fy] = [(end[0] - eye[0]) / long, (end[1] - eye[1]) / long]
    // East, south and up: the right hand of someone who faces north is east.
    const side = [-fy, fx, 0]
    const ahead = [fx * Math.cos(DOWN), fy * Math.cos(DOWN), -Math.sin(DOWN)]
    const up = [fx * Math.sin(DOWN), fy * Math.sin(DOWN), Math.cos(DOWN)]
    const wide = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
    const rows = [side.map((v) => v / wide), up.map((v) => (v * width) / height / wide), ahead, ahead]
    const [ox, oy] = frame.origin
    const matrix = new Array<number>(16)
    rows.forEach((row, r) => {
      matrix[r] = row[0] * unit
      matrix[4 + r] = row[1] * unit
      matrix[8 + r] = row[2] * unit * TALL
      const still = row[2] * base * (1 - TALL) - (row[0] * eye[0] + row[1] * eye[1] + row[2] * (base + EYE))
      // `floorMesh` adds the frame's origin, which is not wanted here.
      matrix[12 + r] = still - matrix[r] * ox - matrix[4 + r] * oy
    })

    const out: number[] = []
    const put = (x: number, z: number, height: number) => frame.put(x, z, base + height / TALL)
    const quad = (points: readonly (readonly number[])[], colour: readonly number[]) => {
      for (const i of [0, 1, 2, 0, 2, 3]) out.push(...points[i], ...colour)
    }
    const way = Math.atan2(to[1] - from[1], to[0] - from[0])
    const [cos, sin] = [Math.cos(way), Math.sin(way)]
    const spot = (along: number, aside: number, height: number) =>
      put(from[0] + cos * along - sin * aside, from[1] + sin * along + cos * aside, height)
    const flat = (a0: number, a1: number, b: number, height: number, colour: readonly number[]) =>
      quad([spot(a0, -b, height), spot(a1, -b, height), spot(a1, b, height), spot(a0, b, height)], colour)
    flat(-20, 90, 60, CEILING, [0.8, 0.81, 0.8])
    for (let along = 2; along < 60; along += 4.5) flat(along, along + 1.3, 0.35, CEILING - 0.02, [1, 1, 0.96])

    for (const { x, z, way, step, clothes } of walkers) {
      const [c, s] = [Math.cos(way), Math.sin(way)]
      const at = (along: number, aside: number, height: number) =>
        put(x + c * along - s * aside, z + s * along + c * aside, height)
      /** An upright column with eight sides, lit from one of them. */
      const column = (
        along: number,
        aside: number,
        low: number,
        high: number,
        wide: number,
        deep: number,
        ink: string,
        lean = 0,
      ) => {
        const colour = rgb(ink)
        const ring = Array.from({ length: 8 }, (_, i) => ((i + 0.5) / 8) * 2 * Math.PI)
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % 8]
          const light = 0.8 + 0.25 * Math.cos(a + way - 0.8)
          const corner = (t: number, h: number, off: number) =>
            at(along + off + deep * Math.cos(t), aside + wide * Math.sin(t), h)
          quad(
            [corner(a, low, lean), corner(b, low, lean), corner(b, high, 0), corner(a, high, 0)],
            colour.map((v) => Math.min(1, v * light)),
          )
          out.push(
            ...corner(a, high, 0),
            ...colour,
            ...corner(b, high, 0),
            ...colour,
            ...at(along, aside, high),
            ...colour,
          )
        })
      }
      const swing = 0.24 * Math.sin(step * Math.PI)
      column(0, -0.1, 0, 0.86, 0.085, 0.1, clothes[1], swing)
      column(0, 0.1, 0, 0.86, 0.085, 0.1, clothes[1], -swing)
      column(0, 0, 0.82, 1.46, 0.21, 0.13, clothes[0])
      column(0, -0.26, 0.85, 1.42, 0.055, 0.065, clothes[0], -swing)
      column(0, 0.26, 0.85, 1.42, 0.055, 0.065, clothes[0], swing)
      column(0, 0, 1.46, 1.54, 0.06, 0.06, '#a98a74')
      column(0, 0, 1.52, 1.74, 0.095, 0.11, '#a98a74')
      column(0, 0, 1.68, 1.78, 0.105, 0.12, '#40362f')
    }
    gl!.viewport(0, 0, width, height)
    gl!.clearColor(0.74, 0.76, 0.76, 1)
    gl!.clear(gl!.COLOR_BUFFER_BIT)
    mesh.draw(gl!, matrix, 0, 1, false, false, new Float32Array(out))
  }
  return {
    draw,
    dispose() {
      mesh.dispose(gl)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
