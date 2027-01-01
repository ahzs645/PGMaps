import type { DisplayFloor } from './mapFloors'
import { eyeOf } from './behindBuildings'
import type { FloorSurround } from './floorSurround'
import type { Theatre } from './hallFrames'
import { floorPoint, roomAt } from './roomAreas'

/** The floor's vertex shader. `declare` and `also` add what another look of the same floor takes. */
export const floorVertex = (declare = '', also = '') => `#version 300 es
in vec3 position; in vec3 colour; in float priority;
uniform mat4 matrix; uniform vec4 depth; out vec3 tint;
${declare}
void main(){
  gl_Position = matrix * vec4(position, 1.);
  // Its own near and far planes: floor, tint and stairs are centimetres apart.
  gl_Position.z = depth.x * gl_Position.w + depth.y;
  // Break a depth tie without moving the outline or the picking plane.
  // For depth A + B/w, the clip-space change for 1 mm is |B| * dw / w.
  float w = gl_Position.w;
  if (w > 0.) gl_Position.z -= priority * max(depth.z / w, depth.w * w);
  tint = colour;
  ${also}
}`
const FRAGMENT = `#version 300 es
precision highp float; in vec3 tint; uniform float alpha; out vec4 result;
void main(){ result = vec4(tint * alpha, alpha); }`

/** How far behind its place the fill of a gap is drawn, in millimetres. */
export const GAPS_BEHIND = 300

/** What the map looks at, in the frame's own units, and how close it is. */
export interface FloorFocus {
  at: readonly number[]
  zoom: number
}

/** The camera of a frame, for what `FloorLook` draws itself. */
export interface FloorView {
  matrix: Float32Array
  depth: [number, number, number, number]
  alpha: number
  focus?: FloorFocus
  /** What of the lecture theatres shows. */
  theatre: Theatre
  /** How far the folding gates are open, from 0 to 1. */
  gates: number
}

/** Another look for the same floor: its real materials (`indoorMaterials.ts`), which load only when chosen. */
export interface FloorLook {
  shaders: [vertex: string, fragment: string]
  /** One number for each vertex: its material's place in the table that `setUp` gives the shader. */
  kinds: Uint8Array
  setUp(gl: WebGL2RenderingContext, program: WebGLProgram): void
  /** What stands in the halls, drawn last and in the floor's own depth. `extent` holds its corners. */
  halls?: {
    extent: Float32Array
    upload(gl: WebGL2RenderingContext): {
      draw(gl: WebGL2RenderingContext, view: FloorView): void
      dispose(gl: WebGL2RenderingContext): void
    }
  }
}

interface Uploaded {
  from: Float32Array
  vao: WebGLVertexArrayObject
  buffer: WebGLBuffer
}

export interface FloorProjection {
  /** CSS pixels as of the last drawn frame, or null behind the camera. */
  project(at: readonly number[], width: number, height: number): [number, number] | null
  room(x: number, y: number): string | undefined
  /** Whether a building without this floor stands in front of a place. */
  behind?(at: readonly number[]): boolean
}

/**
 * The single cutaway renderer. The web layer and the phone's transparent
 * canvas supply a Mercator camera, the height offset and the draw order.
 * All the geometry, depth passes and picking use the identical matrix.
 */
export function floorMesh(
  scene: DisplayFloor,
  canvas: () => { clientWidth: number; clientHeight: number },
  walls?: Float32Array,
) {
  const { positions, colours, indices, depth = 0, common, plain, frame, look } = scene
  const matrix = new Float32Array(16)
  let drawn = false
  let gpu:
    | {
        program: WebGLProgram
        vao: WebGLVertexArrayObject
        exterior?: WebGLVertexArrayObject
        standing?: Uploaded
        whole?: Uploaded
        around?: Uploaded
        hides?: Uploaded
        halls?: ReturnType<NonNullable<FloorLook['halls']>['upload']>
        buffers: WebGLBuffer[]
        precisionStep: number
        uniforms: Record<'matrix' | 'depth' | 'alpha', WebGLUniformLocation | null>
      }
    | undefined
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  const cover = (points: Float32Array, stride = 3) => {
    for (let i = 0; i < points.length; i += stride) {
      for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], points[i + k])
        high[k] = Math.max(high[k], points[i + k])
      }
    }
    return Array.from({ length: 8 }, (_, n) => [0, 1, 2].map((k) => (n & (1 << k) ? high : low)[k]))
  }
  if (walls) cover(walls)
  if (look?.halls) cover(look.halls.extent)
  let corners = cover(positions)
  const distance = (p: readonly number[]) => matrix[3] * p[0] + matrix[7] * p[1] + matrix[11] * p[2] + matrix[15]
  /** Interleaved position and colour, uploaded again only when it is a different array. */
  function outdoors(gl: WebGL2RenderingContext, kind: 'standing' | 'whole' | 'around' | 'hides', from?: Float32Array) {
    if (!gpu || gpu[kind]?.from === from) return
    const last = gpu[kind]
    if (last) {
      gl.deleteVertexArray(last.vao)
      gl.deleteBuffer(last.buffer)
      gpu[kind] = undefined
    }
    if (!from?.length) return
    // Taller than a cut floor. Keep the near plane clear of it.
    corners = cover(from, 6)
    const vao = gl.createVertexArray()!
    const buffer = gl.createBuffer()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, from, gl.STATIC_DRAW)
    for (const [name, offset] of [
      ['position', 0],
      ['colour', 12],
    ] as const) {
      const location = gl.getAttribLocation(gpu.program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset)
    }
    gl.bindVertexArray(null)
    gpu[kind] = { from, vao, buffer }
  }
  return {
    upload(gl: WebGL2RenderingContext) {
      const program = gl.createProgram()!
      for (const [type, source] of [
        [gl.VERTEX_SHADER, look?.shaders[0] ?? floorVertex()],
        [gl.FRAGMENT_SHADER, look?.shaders[1] ?? FRAGMENT],
      ] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        // The graphics context went while the floor was added. It is added again on the next one.
        if (gl.isContextLost()) return
        throw Error(gl.getProgramInfoLog(program) ?? 'The floor could not be drawn')
      }
      const vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      const attribute = (
        name: string,
        data: Float32Array | Uint8Array | Int8Array,
        type: number,
        normalized: boolean,
        size = 3,
      ) => {
        const buffer = gl.createBuffer()!
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
        const location = gl.getAttribLocation(program, name)
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, size, type, normalized, 0, 0)
        return buffer
      }
      const order = gl.createBuffer()!
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
      const buffers = [
        attribute('position', positions, gl.FLOAT, false),
        attribute('colour', colours, gl.UNSIGNED_BYTE, true),
        attribute('priority', scene.depthOrder, gl.BYTE, false, 1),
        order,
      ]
      if (look) {
        buffers.push(attribute('kind', look.kinds, gl.UNSIGNED_BYTE, false, 1))
        gl.useProgram(program)
        look.setUp(gl, program)
      }
      const exterior = walls?.length ? gl.createVertexArray()! : undefined
      if (exterior && walls) {
        gl.bindVertexArray(exterior)
        buffers.push(attribute('position', walls, gl.FLOAT, false, 3))
      }
      gl.bindVertexArray(null)
      const uniform = (name: string) => gl.getUniformLocation(program, name)
      gpu = {
        program,
        vao,
        exterior,
        halls: look?.halls?.upload(gl),
        buffers,
        // NDC spans two units. Allow for vertex rounding at 24 bits
        // and keep at least two distinct depth values at 16 bits.
        precisionStep: gl.getParameter(gl.DEPTH_BITS) === 16 ? 4 / 2 ** 16 : 16 / 2 ** 24,
        uniforms: { matrix: uniform('matrix'), depth: uniform('depth'), alpha: uniform('alpha') },
      }
    },
    draw(
      gl: WebGL2RenderingContext,
      projection: ArrayLike<number>,
      offset: number,
      alpha: number,
      { theatre, gates }: Pick<FloorView, 'theatre' | 'gates'>,
      tilted = false,
      standing?: Float32Array,
      focus?: FloorFocus,
      /** The buildings that stand whole, as the outside drew them. The floor stays behind. */
      whole?: Float32Array,
      /** The ground beside the floor, and what closes its gaps. */
      around?: FloorSurround,
      /** The ground and the roofs below the floor, which are on the map already and hide some of `standing`. */
      hides?: Float32Array,
    ) {
      if (!gpu) return
      outdoors(gl, 'standing', standing)
      outdoors(gl, 'whole', whole)
      outdoors(gl, 'around', around?.vertices)
      outdoors(gl, 'hides', hides)
      const [x, y] = frame.origin
      const z = offset * frame.metre
      for (let i = 0; i < 12; i++) matrix[i] = projection[i]
      for (let row = 0; row < 4; row++)
        matrix[12 + row] =
          projection[row] * x + projection[4 + row] * y + projection[8 + row] * z + projection[12 + row]
      drawn = true
      const far = Math.max(...corners.map(distance)) * 1.01
      if (far <= 0) return
      const near = Math.max(Math.min(...corners.map(distance)) * 0.99, far / 400)
      gl.useProgram(gpu.program)
      gl.uniformMatrix4fv(gpu.uniforms.matrix, false, matrix)
      const b = (-2 * far * near) / (far - near)
      const millimetre = Math.hypot(matrix[3], matrix[7], matrix[11]) * frame.metre * 0.001
      const planes: FloorView['depth'] = [(far + near) / (far - near), b, -b * millimetre, gpu.precisionStep]
      gl.uniform4f(gpu.uniforms.depth, ...planes)
      gl.uniform1f(gpu.uniforms.alpha, alpha)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(true)
      gl.depthRange(0, 1)
      gl.disable(gl.STENCIL_TEST)
      gl.disable(gl.CULL_FACE)
      gl.clearDepth(1)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      if (alpha < 1) {
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      } else gl.disable(gl.BLEND)
      if (tilted && gpu.exterior && walls) {
        // The floor clears terrain depth above. Restore the perimeter
        // without painting over the windows and doors of the exterior.
        // A little closer: the floor's own stairwells have sides in the plane of these walls, and those showed in front
        // of the ground outside.
        gl.enable(gl.POLYGON_OFFSET_FILL)
        gl.polygonOffset(-1, -4)
        gl.bindVertexArray(gpu.exterior)
        gl.colorMask(false, false, false, false)
        gl.drawArrays(gl.TRIANGLES, 0, walls.length / 3)
        gl.colorMask(true, true, true, true)
        gl.disable(gl.POLYGON_OFFSET_FILL)
      }
      if (gpu.whole) {
        // A little further off than they are: the earth beside the floor stands in the plane of their walls, and has
        // to cover the grass that the map drew there.
        gl.enable(gl.POLYGON_OFFSET_FILL)
        gl.polygonOffset(1, 4)
        gl.bindVertexArray(gpu.whole.vao)
        gl.colorMask(false, false, false, false)
        gl.drawArrays(gl.TRIANGLES, 0, gpu.whole.from.length / 6)
        gl.colorMask(true, true, true, true)
        gl.disable(gl.POLYGON_OFFSET_FILL)
      }
      if (gpu.around && around) {
        // From outside, the sides hide the floor that is behind the ground. The ground itself is drawn already.
        gl.bindVertexArray(gpu.around.vao)
        gl.enable(gl.CULL_FACE)
        gl.frontFace(gl.CCW)
        gl.cullFace(gl.FRONT)
        gl.colorMask(false, false, false, false)
        gl.drawArrays(gl.TRIANGLES, around.sides, around.hides - around.sides)
        gl.colorMask(true, true, true, true)
        gl.cullFace(gl.BACK)
        gl.drawArrays(gl.TRIANGLES, 0, around.sides)
        gl.disable(gl.CULL_FACE)
        // What closes the gaps goes a few centimetres past the walls, and drew a line along the foot of them.
        const priority = gl.getAttribLocation(gpu.program, 'priority')
        gl.vertexAttrib1f(priority, -GAPS_BEHIND)
        gl.drawArrays(gl.TRIANGLES, around.hides, around.vertices.length / 6 - around.hides)
        gl.vertexAttrib1f(priority, 0)
      }
      gl.bindVertexArray(gpu.vao)
      const draw = (from: number, to: number) => {
        if (to > from) gl.drawElements(gl.TRIANGLES, to - from, gl.UNSIGNED_INT, from * 4)
      }
      if (depth) {
        // The deck can also hide lower flights. Keep the terrain clear and
        // preserve the outdoor path already drawn on the deck.
        gl.colorMask(false, false, false, false)
        draw(0, depth)
        gl.colorMask(true, true, true, true)
      }
      draw(depth, common)
      if (theatre !== 'flat' && indices.length > plain) draw(plain, indices.length)
      else draw(common, plain)
      gl.bindVertexArray(null)
      // Before the ground, which is higher than the halls of some floors.
      gpu.halls?.draw(gl, { matrix, depth: planes, alpha, focus, theatre, gates })
      if (gpu.standing) {
        gl.useProgram(gpu.program)
        if (alpha < 1) gl.enable(gl.BLEND)
        else gl.disable(gl.BLEND)
        if (gpu.hides) {
          gl.bindVertexArray(gpu.hides.vao)
          // A little further off, for what is on a wall.
          gl.enable(gl.POLYGON_OFFSET_FILL)
          gl.polygonOffset(1, 4)
          gl.colorMask(false, false, false, false)
          gl.drawArrays(gl.TRIANGLES, 0, gpu.hides.from.length / 6)
          gl.colorMask(true, true, true, true)
          gl.disable(gl.POLYGON_OFFSET_FILL)
        }
        gl.bindVertexArray(gpu.standing.vao)
        gl.drawArrays(gl.TRIANGLES, 0, gpu.standing.from.length / 6)
        gl.bindVertexArray(null)
      }
    },
    dispose(gl: WebGL2RenderingContext) {
      if (!gpu) return
      outdoors(gl, 'standing')
      outdoors(gl, 'whole')
      outdoors(gl, 'around')
      outdoors(gl, 'hides')
      gpu.halls?.dispose(gl)
      for (const buffer of gpu.buffers) gl.deleteBuffer(buffer)
      gl.deleteVertexArray(gpu.vao)
      if (gpu.exterior) gl.deleteVertexArray(gpu.exterior)
      gl.deleteProgram(gpu.program)
      gpu = undefined
      drawn = false
    },
    room(x: number, y: number) {
      if (!drawn) return
      const { clientWidth, clientHeight } = canvas()
      const u = (2 * x) / clientWidth - 1
      const v = 1 - (2 * y) / clientHeight
      return roomAt(scene.rooms, (height) => floorPoint(matrix, u, v, height))
    },
    /** Where the camera is, and the place on a height that is under a point of the canvas. */
    eye: () => (drawn ? eyeOf(matrix) : undefined),
    under(x: number, y: number, height: number) {
      const { clientWidth, clientHeight } = canvas()
      return floorPoint(matrix, (2 * x) / clientWidth - 1, 1 - (2 * y) / clientHeight, height)
    },
    project(at: readonly number[], width: number, height: number): [number, number] | null {
      if (!drawn) return null
      const w = distance(at)
      if (w <= 0) return null
      const on = (row: number) =>
        (matrix[row] * at[0] + matrix[4 + row] * at[1] + matrix[8 + row] * at[2] + matrix[12 + row]) / w
      return [((on(0) + 1) / 2) * width, ((1 - on(1)) / 2) * height]
    },
  }
}
