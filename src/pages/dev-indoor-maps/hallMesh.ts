/**
 * Draws the tall halls (`hallFrames.ts`) in the floor's own depth. Loaded with `indoorMaterials.ts`.
 *
 * A hall must not hide the floor. Its near side, seen from behind, is cut as low as the drawing's own walls, and so is
 * all of it from far away, straight from above or with the map's middle elsewhere. It rises as the map comes to it,
 * but for one with a `mapTop`, which is cut there from everywhere.
 */
import { fromHall, gatesOf, hallFaces, raisedWalls, toHall, type Hall } from './hallFrames'
import { floorVertex, type FloorLook, type FloorView } from './floorMesh'
import ground from './campus-ground.json'
import type { Frame } from './mapFloors'

type XY = [number, number]
export type Upright = { a: XY; b: XY; top: number }

const STRIDE = 32
/** A hall's floor lies over the drawing's: see `depthOrder` in `floorMesh.ts`. */
const FLOOR_ORDER = 9
/** Where the drawing cuts its walls, above their floor. */
const CUT = 0.62
/** A hall of which nothing is this low over the floor hangs from walls that the map cuts: a ceiling, or a wall over an opening. */
const STANDS = 1.7
/** The zooms between which a hall rises. A room that is chosen is shown at 19.4 or closer. */
const FAR = 18.9
const CLOSE = 19.35

const step = (from: number, to: number, value: number) => {
  const x = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return x * x * (3 - 2 * x)
}

/**
 * Where a hall is cut as it lies low and once it has risen, over the sea. `foot` is the open floor's height, `zero` that
 * of Floor 1 for it, and `top` how high the hall is.
 */
export function hallCuts({ mapTop }: Pick<Hall, 'mapTop'>, foot: number, zero: number, top: number) {
  const low = foot + CUT
  if (mapTop === undefined) return { low, top: zero + top + 0.5 }
  const cut = Math.max(low, zero + mapTop)
  return { low: cut, top: cut }
}

/** How much of a hall stands, from 0 to 1. `lean` is 0 for a view straight down. */
export function hallRise(hall: Hall, middle: XY, zoom: number, lean: number) {
  const [t, u] = middle
  const [t0, t1, u0, u1] = hall.extent
  const outside = Math.hypot(Math.max(t0 - t, 0, t - t1), Math.max(u0 - u, 0, u - u1))
  return step(FAR, CLOSE, zoom) * (1 - step(0, 4, outside)) * step(0.12, 0.35, lean)
}

/** The camera's own place, where the projection's first, second and last rows are all nothing. */
export function eyeOf(m: ArrayLike<number>): [number, number, number] {
  const rows = [0, 1, 3].map((r) => [m[r], m[4 + r], m[8 + r], -m[12 + r]])
  const det = (a: number[], b: number[], c: number[]) =>
    a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  const [a, b, c] = rows
  const whole = det(a, b, c)
  return [0, 1, 2].map((k) => {
    const [p, q, r] = rows.map((row) => row.map((v, i) => (i === k ? row[3] : v)))
    return det(p, q, r) / whole
  }) as [number, number, number]
}

export interface HallLook {
  shader: string
  table: Float32Array
  row: (material: string) => number
  colour: (material: string, dark: boolean) => [number, number, number]
}

/** Glass last, over what is behind it. */
const solidFirst = (faces: ReturnType<typeof hallFaces>) =>
  faces.sort((a, b) => Number(a.cover < 1) - Number(b.cover < 1))

/** Room for the corners of so many triangles, and how many of them are written. */
function vertices(room: number) {
  const bytes = new ArrayBuffer(room * STRIDE)
  return {
    bytes,
    floats: new Float32Array(bytes),
    signed: new Int8Array(bytes),
    plain: new Uint8Array(bytes),
    count: 0,
  }
}
type Vertices = ReturnType<typeof vertices>

/** Whether anything of a hall stands on the floor. `low` is the storey's own height in the hall's metres. */
export const stands = (faces: ReturnType<typeof hallFaces>, low: number) =>
  faces.some(({ corners }) => corners.some(([, , h]) => h < low + STANDS))

/** The halls that a floor shows, ready for the graphics card. `uprights` are the cut walls of its drawing. */
export function* hallMeshSteps(
  halls: Hall[],
  floor: string,
  base: number,
  frame: Frame,
  dark: boolean,
  uprights: (hall: Hall) => Generator<void, Upright[]>,
  look: HallLook,
): Generator<void, FloorLook['halls']> {
  const shown = halls.filter((hall) => floor in hall.floors && !hall.walkOnly)
  if (!shown.length) return undefined
  const inPlan = planOf(frame)
  const zero = frame.put(0, 0, 0)
  const unit = Math.hypot(...frame.put(1, 0, 0).map((v, k) => v - zero[k]))
  const footOf = (hall: Hall) =>
    hall.foot?.[floor] === undefined ? base : ground.floor1 + hall.floors[floor] + hall.foot[floor]
  const pieces: { hall: Hall; shift: number; faces: ReturnType<typeof hallFaces> }[] = []
  for (const hall of shown) {
    yield
    const shift = hall.floors[floor]
    const faces = hallFaces(hall, floor)
    for (const part of hall.parts)
      if (part.shape === 'raise' && (!part.floors || part.floors.includes(floor)))
        for (const face of raisedWalls(part.area, part.to, yield* uprights(hall)))
          faces.push({ ...face, material: part.material })
    // The walk through the rooms has the walls that it hangs from. What comes with a theatre's steps stands on those.
    if (!hall.shows && !stands(faces, footOf(hall) - ground.floor1 - shift)) continue
    solidFirst(faces)
    pieces.push({ hall, shift, faces })
  }
  const count = pieces.reduce((sum, { faces }) => sum + faces.reduce((n, f) => n + 3 * (f.corners.length - 2), 0), 0)
  const all = vertices(count)
  const extent: number[] = []
  const ranges: {
    hall: Hall
    start: number
    glass: number
    end: number
    low: number
    top: number
    middle: number[]
  }[] = []
  /** Writes the faces of a hall from where the list has come to. */
  const writer = ({ hall, shift }: Pick<(typeof pieces)[number], 'hall' | 'shift'>) => {
    const put = ([t, u, h]: readonly number[]) => frame.put(...fromHall(hall, t, u), ground.floor1 + shift + h)
    const turn = (n: readonly number[]) => {
      const [x, z] = [n[0] * hall.along[0] + n[1] * hall.across[0], n[0] * hall.along[1] + n[1] * hall.across[1]]
      const at = frame.put(x, z, 0)
      return [(at[0] - zero[0]) / unit, (at[1] - zero[1]) / unit, n[2] ?? 0]
    }
    const write = (to: Vertices, face: (typeof pieces)[number]['faces'][number]) => {
      const { floats, signed, plain } = to
      const normal = turn(face.normal)
      const inward = turn(face.inward)
      const [side, along] = [face.normal[1], face.normal[0]]
      // Lit from above and a little from one side, so that the faces of a beam differ.
      const lit = face.normal[2] > 0.7 ? 1.04 : face.normal[2] < -0.5 ? 0.62 : 0.86 + 0.09 * side * side + 0.05 * along
      const colour = look.colour(face.material, dark).map((c) => Math.min(255, Math.round(c * lit)))
      const row = look.row(face.material)
      const corners = face.corners.map(put)
      for (let k = 1; k + 1 < corners.length; k++)
        for (const i of [0, k, k + 1]) {
          floats.set([...corners[i], ...face.place[i]], to.count * 8)
          const at = to.count * STRIDE + 20
          for (let c = 0; c < 3; c++) signed[at + c] = Math.round(127 * normal[c])
          plain[at + 3] = row
          signed[at + 4] = Math.round(127 * inward[0])
          signed[at + 5] = Math.round(127 * inward[1])
          plain[at + 6] = face.oneSided ? 1 : 0
          plain[at + 7] = Math.round(255 * face.cover)
          plain.set(colour, at + 8)
          signed[at + 11] = face.normal[2] > 0.99 ? FLOOR_ORDER : 0
          to.count++
        }
      return corners
    }
    return { put, write }
  }
  for (const piece of pieces) {
    const { hall, shift, faces } = piece
    const { put, write } = writer(piece)
    const start = all.count
    let glass = -1
    let top = 0
    for (const [i, face] of faces.entries()) {
      if (i % 64 === 0) yield
      if (face.cover < 1 && glass < 0) glass = all.count
      for (const c of face.corners) top = Math.max(top, c[2])
      for (const c of write(all, face)) extent.push(...c)
    }
    const [t0, t1, u0, u1] = hall.extent
    ranges.push({
      hall,
      start,
      glass: glass < 0 ? all.count : glass,
      end: all.count,
      ...hallCuts(hall, footOf(hall), ground.floor1 + shift, top),
      middle: put([(t0 + t1) / 2, (u0 + u1) / 2, footOf(hall) - ground.floor1 - shift]),
    })
  }

  /** The halls whose folding gates move, and their corners with those so far open. */
  const gated = pieces.flatMap((piece, k) =>
    gatesOf(piece.hall, floor).length ? [{ piece, start: ranges[k].start, size: ranges[k].end - ranges[k].start }] : [],
  )
  const moved = ({ piece, size }: (typeof gated)[number], open: number) => {
    const own = vertices(size)
    const { write } = writer(piece)
    for (const face of solidFirst(hallFaces(piece.hall, floor, open))) write(own, face)
    return own.bytes
  }

  const vertex = floorVertex(
    `in vec2 place; in vec3 normal; in vec2 inward; in float kind, only, cover;
     uniform vec3 eye; uniform vec2 from; uniform float metre;
     out vec2 on; out float height; flat out int row; flat out vec4 what; `,
    `on = place; height = position.z / metre; row = int(kind + .5);
     what = vec4(only, cover, dot(eye - position, normal) < 0. ? 1. : 0., smoothstep(-.3, 0., dot(inward, from)));`,
  )
  const fragment = `#version 300 es
  precision highp float; in vec3 tint; in vec2 on; in float height; flat in int row; flat in vec4 what;
  uniform float alpha, rise, low, high; uniform vec3 cut; uniform vec4 looks[${look.table.length / 4}]; out vec4 result;
  ${look.shader}
  void main(){
    vec3 colour = pattern(tint, on, looks[row]);
    bool behind = what.z > .5;
    if (height > mix(low, high, rise * what.w) || (behind && what.x > .5)) discard;
    // The inside of a column shows only where it is cut.
    if (behind && what.y > .99) colour = cut;
    result = vec4(min(colour, 1.), 1.) * alpha * what.y;
  }`
  const cut = look.colour('wall-cut', dark).map((c) => c / 255) as [number, number, number]

  return {
    extent: new Float32Array(extent),
    upload(gl) {
      const program = gl.createProgram()!
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
        throw Error(gl.getProgramInfoLog(program) ?? 'The halls could not be drawn')
      const vao = gl.createVertexArray()!
      const buffer = gl.createBuffer()!
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, all.bytes, gl.STATIC_DRAW)
      // As `hallFaces` has them.
      let open = 0
      for (const [name, size, type, normalized, offset] of [
        ['position', 3, gl.FLOAT, false, 0],
        ['place', 2, gl.FLOAT, false, 12],
        ['normal', 3, gl.BYTE, true, 20],
        ['kind', 1, gl.UNSIGNED_BYTE, false, 23],
        ['inward', 2, gl.BYTE, true, 24],
        ['only', 1, gl.UNSIGNED_BYTE, false, 26],
        ['cover', 1, gl.UNSIGNED_BYTE, true, 27],
        ['colour', 3, gl.UNSIGNED_BYTE, true, 28],
        ['priority', 1, gl.BYTE, false, 31],
      ] as const) {
        const location = gl.getAttribLocation(program, name)
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, size, type, normalized, STRIDE, offset)
      }
      gl.bindVertexArray(null)
      const at = (name: string) => gl.getUniformLocation(program, name)
      const uniforms = Object.fromEntries(
        ['matrix', 'depth', 'alpha', 'eye', 'from', 'rise', 'low', 'high'].map((name) => [name, at(name)]),
      )
      gl.useProgram(program)
      gl.uniform1f(at('metre'), frame.metre)
      gl.uniform3f(at('cut'), ...cut)
      gl.uniform4fv(at('looks'), look.table)
      return {
        draw(gl, { matrix, depth, alpha, focus, theatre, gates }: FloorView) {
          if (gated.length && gates !== open) {
            open = gates
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
            for (const one of gated) gl.bufferSubData(gl.ARRAY_BUFFER, one.start * STRIDE, moved(one, open))
          }
          gl.useProgram(program)
          gl.bindVertexArray(vao)
          gl.uniformMatrix4fv(uniforms.matrix, false, matrix)
          gl.uniform4f(uniforms.depth, ...depth)
          gl.uniform1f(uniforms.alpha, alpha)
          const eye = eyeOf(matrix)
          gl.uniform3f(uniforms.eye, ...eye)
          const plan = focus && inPlan(focus.at[0], focus.at[1])
          const rises = ranges.map(({ hall, middle }) => {
            const away = eye.map((v, k) => v - middle[k])
            const level = Math.hypot(away[0], away[1])
            const lean = level / Math.hypot(...away)
            const rise = hall.whole ? 1 : plan ? hallRise(hall, toHall(hall, ...plan), focus.zoom, lean) : 0
            return { rise, from: [away[0] / level, away[1] / level] }
          })
          const draw = (k: number, start: number, end: number) => {
            const { shows } = ranges[k].hall
            if (end <= start || (shows && !shows.includes(theatre))) return
            gl.uniform2f(uniforms.from, rises[k].from[0], rises[k].from[1])
            gl.uniform1f(uniforms.rise, rises[k].rise)
            gl.uniform1f(uniforms.low, ranges[k].low)
            gl.uniform1f(uniforms.high, ranges[k].top)
            gl.drawArrays(gl.TRIANGLES, start, end - start)
          }
          ranges.forEach(({ start, glass }, k) => draw(k, start, glass))
          if (rises.some(({ rise }) => rise > 0)) {
            gl.enable(gl.BLEND)
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
            gl.depthMask(false)
            ranges.forEach(({ glass, end }, k) => rises[k].rise && draw(k, glass, end))
            gl.depthMask(true)
          }
          gl.bindVertexArray(null)
        },
        dispose(gl) {
          gl.deleteVertexArray(vao)
          gl.deleteBuffer(buffer)
          gl.deleteProgram(program)
        },
      }
    },
  }
}

/** The way from the frame's own square back to the drawing's x and z. */
export function planOf(frame: Frame): (x: number, y: number) => XY {
  const zero = frame.put(0, 0, 0)
  const [a, b] = frame.put(1, 0, 0).map((v, k) => v - zero[k])
  const [c, d] = frame.put(0, 1, 0).map((v, k) => v - zero[k])
  const size = a * d - b * c
  return (x, y) => {
    const [dx, dy] = [x - zero[0], y - zero[1]]
    return [(dx * d - dy * c) / size, (dy * a - dx * b) / size]
  }
}
