import type { CustomLayerInterface, Map as MapGL } from 'maplibre-gl'
import { terrainOffset, venueOf, type FloorScene } from './mapFloors'
import { floorPoint, roomAt } from './roomAreas'

const VERTEX = `#version 300 es
in vec3 position; in vec3 colour; uniform mat4 matrix; uniform vec2 depth; out vec3 tint;
void main(){
  gl_Position = matrix * vec4(position, 1.);
  // Its own near and far planes: floor, tint and stairs are centimetres apart.
  gl_Position.z = depth.x * gl_Position.w + depth.y;
  tint = colour;
}`
const FRAGMENT = `#version 300 es
precision highp float; in vec3 tint; uniform float alpha; out vec4 result;
void main(){ result = vec4(tint * alpha, alpha); }`

const FADE = 220

/** A change of direction continues from the visible fraction, even mid-gesture. */
export function floorFade(now = () => performance.now()) {
  let from = 0
  let target = 0
  let start = 0
  const opacity = () => {
    if (from === target) return target
    const elapsed = (now() - start) / FADE
    const value = target ? Math.min(1, from + elapsed) : Math.max(0, from - elapsed)
    if (value === target) from = target
    return value
  }
  return {
    opacity,
    settled: () => opacity() === target,
    setShown(shown: boolean) {
      if (target === Number(shown)) return
      from = opacity()
      target = Number(shown)
      start = now()
    },
  }
}

export interface FloorLayer extends CustomLayerInterface {
  /** Where a point of the scene is on screen, in CSS pixels, as of the last frame; null behind the eye. */
  project: (at: readonly number[], width: number, height: number) => [number, number] | null
  room: (x: number, y: number) => string | undefined
  setSteps: (shown: boolean) => void
  setShown: (shown: boolean) => void
  /** The fraction on screen, from 0 to 1. */
  opacity: () => number
  /** Whether the transition has finished in either direction. */
  settled: () => boolean
}

/**
 * One floor, drawn over everything already on the map. The ground round the building is higher than
 * some floors and the map's own surface would otherwise cover them, so the floor starts from a clear
 * depth buffer and hides only itself.
 */
export function floorLayer(id: string, scene: FloorScene): FloorLayer {
  const { positions, colours, indices, depth = 0, common, plain, frame } = scene
  const venue = venueOf(scene.storey)
  const matrix = new Float32Array(16)
  let map: MapGL | undefined
  let drawn = false
  const fade = floorFade()
  let steps = false
  let gpu:
    | {
        program: WebGLProgram
        vao: WebGLVertexArrayObject
        buffers: WebGLBuffer[]
        uniforms: Record<'matrix' | 'depth' | 'alpha', WebGLUniformLocation | null>
      }
    | undefined
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], positions[i + k])
      high[k] = Math.max(high[k], positions[i + k])
    }
  }
  const corners = Array.from({ length: 8 }, (_, n) => [0, 1, 2].map((k) => (n & (1 << k) ? high : low)[k]))
  const distance = (p: readonly number[]) => matrix[3] * p[0] + matrix[7] * p[1] + matrix[11] * p[2] + matrix[15]
  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(owner, context) {
      map = owner
      const gl = context as WebGL2RenderingContext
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
      const attribute = (name: string, data: Float32Array | Uint8Array, type: number, normalized: boolean) => {
        const buffer = gl.createBuffer()!
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
        const location = gl.getAttribLocation(program, name)
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, 3, type, normalized, 0, 0)
        return buffer
      }
      const order = gl.createBuffer()!
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
      const buffers = [
        attribute('position', positions, gl.FLOAT, false),
        attribute('colour', colours, gl.UNSIGNED_BYTE, true),
        order,
      ]
      gl.bindVertexArray(null)
      const uniform = (name: string) => gl.getUniformLocation(program, name)
      gpu = {
        program,
        vao,
        buffers,
        uniforms: { matrix: uniform('matrix'), depth: uniform('depth'), alpha: uniform('alpha') },
      }
    },
    render(context, args) {
      const alpha = fade.opacity()
      if (!fade.settled()) map?.triggerRepaint()
      if (!alpha) return
      const projection = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
      if (!map || !gpu || !projection) return
      const gl = context as WebGL2RenderingContext
      const [x, y] = frame.origin
      const z = terrainOffset(venue, map.getCenterElevation()) * frame.metre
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
      gl.uniform2f(gpu.uniforms.depth, (far + near) / (far - near), (-2 * far * near) / (far - near))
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
      gl.bindVertexArray(gpu.vao)
      const draw = (from: number, to: number) => {
        if (to > from) gl.drawElements(gl.TRIANGLES, to - from, gl.UNSIGNED_INT, from * 4)
      }
      if (depth) {
        // Only the deck can hide lower flights. Keep the terrain clear and
        // preserve the outdoor path already drawn on the deck.
        gl.colorMask(false, false, false, false)
        draw(0, depth)
        gl.colorMask(true, true, true, true)
      }
      draw(depth, common)
      if (steps && indices.length > plain) draw(plain, indices.length)
      else draw(common, plain)
      gl.bindVertexArray(null)
    },
    onRemove(_map, context) {
      const gl = context as WebGL2RenderingContext
      if (!gpu) return
      for (const buffer of gpu.buffers) gl.deleteBuffer(buffer)
      gl.deleteVertexArray(gpu.vao)
      gl.deleteProgram(gpu.program)
      gpu = undefined
      drawn = false
    },
    room(x, y) {
      if (!drawn || !map) return
      const { clientWidth, clientHeight } = map.getCanvas()
      const u = (2 * x) / clientWidth - 1
      const v = 1 - (2 * y) / clientHeight
      return roomAt(scene.rooms, (height) => floorPoint(matrix, u, v, height))
    },
    project(at, width, height) {
      if (!drawn) return null
      const w = distance(at)
      if (w <= 0) return null
      const on = (row: number) =>
        (matrix[row] * at[0] + matrix[4 + row] * at[1] + matrix[8 + row] * at[2] + matrix[12 + row]) / w
      return [((on(0) + 1) / 2) * width, ((1 - on(1)) / 2) * height]
    },
    setSteps(shown) {
      steps = shown
      map?.triggerRepaint()
    },
    setShown(shown) {
      fade.setShown(shown)
      map?.triggerRepaint()
    },
    opacity: fade.opacity,
    settled: fade.settled,
  }
}
