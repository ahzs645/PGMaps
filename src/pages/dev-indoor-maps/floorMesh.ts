import type { DisplayFloor } from './mapFloors'
import { floorPoint, roomAt } from './roomAreas'

const VERTEX = `#version 300 es
in vec3 position; in vec3 colour; in float priority;
uniform mat4 matrix; uniform vec4 depth; out vec3 tint;
void main(){
  gl_Position = matrix * vec4(position, 1.);
  // Its own near and far planes: floor, tint and stairs are centimetres apart.
  gl_Position.z = depth.x * gl_Position.w + depth.y;
  // Break a depth tie without moving the outline or the picking plane.
  // For depth A + B/w, the clip-space change for 1 mm is |B| * dw / w.
  float w = gl_Position.w;
  if (w > 0.) gl_Position.z -= priority * max(depth.z / w, depth.w * w);
  tint = colour;
}`
const FRAGMENT = `#version 300 es
precision highp float; in vec3 tint; uniform float alpha; out vec4 result;
void main(){ result = vec4(tint * alpha, alpha); }`

export interface FloorProjection {
  /** CSS pixels as of the last drawn frame, or null behind the camera. */
  project(at: readonly number[], width: number, height: number): [number, number] | null
  room(x: number, y: number): string | undefined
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
  const { positions, colours, indices, depth = 0, common, plain, frame } = scene
  const matrix = new Float32Array(16)
  let drawn = false
  let gpu:
    | {
        program: WebGLProgram
        vao: WebGLVertexArrayObject
        exterior?: WebGLVertexArrayObject
        standing?: { from: Float32Array; vao: WebGLVertexArrayObject; buffer: WebGLBuffer }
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
  let corners = cover(positions)
  const distance = (p: readonly number[]) => matrix[3] * p[0] + matrix[7] * p[1] + matrix[11] * p[2] + matrix[15]
  /** Interleaved position and colour, uploaded again only when it is a different array. */
  function outdoors(gl: WebGL2RenderingContext, from?: Float32Array) {
    if (!gpu || gpu.standing?.from === from) return
    if (gpu.standing) {
      gl.deleteVertexArray(gpu.standing.vao)
      gl.deleteBuffer(gpu.standing.buffer)
      gpu.standing = undefined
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
    gpu.standing = { from, vao, buffer }
  }
  return {
    upload(gl: WebGL2RenderingContext) {
      const program = gl.createProgram()!
      for (const [type, source] of [
        [gl.VERTEX_SHADER, VERTEX],
        [gl.FRAGMENT_SHADER, FRAGMENT],
      ] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(program) ?? 'The floor could not be drawn')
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
      steps: boolean,
      tilted = false,
      standing?: Float32Array,
    ) {
      if (!gpu) return
      outdoors(gl, standing)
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
      gl.uniform4f(gpu.uniforms.depth, (far + near) / (far - near), b, -b * millimetre, gpu.precisionStep)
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
        gl.bindVertexArray(gpu.exterior)
        gl.colorMask(false, false, false, false)
        gl.drawArrays(gl.TRIANGLES, 0, walls.length / 3)
        gl.colorMask(true, true, true, true)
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
      if (steps && indices.length > plain) draw(plain, indices.length)
      else draw(common, plain)
      if (gpu.standing) {
        gl.bindVertexArray(gpu.standing.vao)
        gl.drawArrays(gl.TRIANGLES, 0, gpu.standing.from.length / 6)
      }
      gl.bindVertexArray(null)
    },
    dispose(gl: WebGL2RenderingContext) {
      if (!gpu) return
      outdoors(gl)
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
