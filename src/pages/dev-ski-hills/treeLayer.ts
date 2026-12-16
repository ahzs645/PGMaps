import type { CustomLayerInterface, Map as MapLibreMap } from 'maplibre-gl'
import { standingTrees } from '@hart-ski-hill'
import { farToNear, mercatorX, mercatorY, shareShown, type Forest } from './forest'

const RAD = Math.PI / 180
const EARTH_CIRCUMFERENCE = 40_075_016.7
/** A tree's drawn height for its real one, as the drawn trail map has it. */
const DRAWN_HEIGHT = 0.85
const LEAST_PIXELS = 7.5
/** How far the map turns before the trees are put in order again. */
const RESORT_DEGREES = 3
const FLOATS = 7

const VERTEX = `#version 300 es
precision highp float;
in vec2 a_corner;
in vec3 a_foot;
in vec2 a_size;
in float a_kind;
in float a_rank;
uniform mat4 u_matrix;
uniform vec2 u_right;
uniform vec3 u_up;
uniform float u_metre;
uniform float u_heights;
uniform float u_least;
uniform float u_centre;
uniform float u_shown;
out vec2 v_at;
out float v_alpha;
void main() {
  vec3 foot = vec3(a_foot.xy, a_foot.z * u_heights * u_metre);
  vec4 stem = u_matrix * vec4(foot, 1.0);
  float away = stem.w / u_centre;
  float tall = max(a_size.x, u_least * away) * u_metre;
  float wide = max(a_size.y, u_least * away * 0.62) * u_metre;
  // The picture faces the camera, as on a drawn trail map: upright on a tilted map, lying on a flat one.
  vec4 at = u_matrix * vec4(foot + vec3(u_right * a_corner.x * wide, 0.0) + u_up * a_corner.y * tall, 1.0);
  // Hidden by a ridge when its middle is, so ground that rises behind a tree does not cut its top off.
  vec4 middle = u_matrix * vec4(foot + vec3(0.0, 0.0, tall * 0.6), 1.0);
  at.z = middle.z / middle.w * at.w;
  gl_Position = stem.w <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : at;
  v_at = vec2((a_kind + 0.04 + (a_corner.x + 0.5) * 0.92) / 3.0, 1.0 - a_corner.y);
  v_alpha = clamp((u_shown - a_rank) / (0.15 * u_shown), 0.0, 1.0) * (1.0 - smoothstep(2.2, 4.5, away));
}`

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 v_at;
in float v_alpha;
uniform sampler2D u_trees;
out vec4 colour;
void main() {
  colour = texture(u_trees, v_at) * v_alpha;
  if (colour.a < 0.01) discard;
}`

const CORNERS = new Float32Array([-0.5, 0, 0.5, 0, -0.5, 1, 0.5, 1])

/** Every tree as one small picture standing on the ground, in a single draw. */
export function treeLayer(id: string, forest: Forest): CustomLayerInterface {
  let map: MapLibreMap | null = null
  let program: WebGLProgram | null = null
  let vao: WebGLVertexArrayObject | null = null
  let texture: WebGLTexture | null = null
  let buffers: WebGLBuffer[] = []
  let sorted: { count: number; bearing: number } | null = null
  const uniforms = new Map<string, WebGLUniformLocation | null>()
  const instances = new Float32Array(forest.count * FLOATS)
  const matrix = new Float32Array(16)

  const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
      throw new Error(gl.getShaderInfoLog(shader) ?? 'The tree shader failed')
    return shader
  }

  const sort = (gl: WebGL2RenderingContext, count: number, bearing: number) => {
    const order = farToNear(forest, count, bearing)
    for (let i = 0; i < count; i++) {
      const tree = order[i]
      const tall = forest.height[tree] * DRAWN_HEIGHT
      instances.set(
        [
          forest.x[tree],
          forest.y[tree],
          forest.foot[tree],
          tall,
          Math.max(forest.crown[tree] * 2.5, tall * 0.5),
          tree % 3,
          tree / forest.count,
        ],
        i * FLOATS,
      )
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[1])
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instances, 0, count * FLOATS)
    sorted = { count, bearing }
  }

  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(added, context) {
      const gl = context as WebGL2RenderingContext
      map = added
      sorted = null
      program = gl.createProgram()!
      const shaders = [compile(gl, gl.VERTEX_SHADER, VERTEX), compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)]
      for (const shader of shaders) gl.attachShader(program, shader)
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
        throw new Error(gl.getProgramInfoLog(program) ?? 'The tree shader did not link')
      for (const shader of shaders) gl.deleteShader(shader)
      for (const name of ['matrix', 'right', 'up', 'metre', 'heights', 'least', 'centre', 'shown', 'trees'])
        uniforms.set(name, gl.getUniformLocation(program, `u_${name}`))

      vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      buffers = [gl.createBuffer()!, gl.createBuffer()!]
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0])
      gl.bufferData(gl.ARRAY_BUFFER, CORNERS, gl.STATIC_DRAW)
      const corner = gl.getAttribLocation(program, 'a_corner')
      gl.enableVertexAttribArray(corner)
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[1])
      gl.bufferData(gl.ARRAY_BUFFER, instances.byteLength, gl.DYNAMIC_DRAW)
      for (const [name, size, at] of [
        ['a_foot', 3, 0],
        ['a_size', 2, 3],
        ['a_kind', 1, 5],
        ['a_rank', 1, 6],
      ] as const) {
        const location = gl.getAttribLocation(program, name)
        gl.enableVertexAttribArray(location)
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS * 4, at * 4)
        gl.vertexAttribDivisor(location, 1)
      }
      gl.bindVertexArray(null)

      texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, standingTrees())
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    },
    render(context, args) {
      const projection = args.defaultProjectionData?.mainMatrix
      if (!program || !map || !projection || !forest.count) return
      const centre = map.getCenter()
      const heights = map.getTerrain()?.exaggeration ?? 0
      // Until the first heights land the ground lies at sea level, far below every tree.
      if (heights && !map.queryTerrainElevation(centre)) return
      const gl = context as WebGL2RenderingContext
      const bearing = map.getBearing()
      const pitch = map.getPitch()
      const metre = 1 / (EARTH_CIRCUMFERENCE * Math.cos(centre.lat * RAD))
      const metresPerPixel = 1 / (metre * 512 * 2 ** map.getZoom())
      const shown = shareShown(forest, metresPerPixel, pitch)
      const count = Math.ceil(forest.count * shown)
      const turned = sorted ? Math.abs(((bearing - sorted.bearing + 540) % 360) - 180) : 180
      // Some to spare, so a slow zoom does not sort on every frame.
      if (!sorted || count > sorted.count || turned > RESORT_DEGREES)
        sort(gl, Math.min(forest.count, Math.ceil(count * 1.25)), bearing)

      for (let i = 0; i < 16; i++) matrix[i] = projection[i]
      const at = (x: number, y: number, z: number, row: number) =>
        projection[row] * x + projection[4 + row] * y + projection[8 + row] * z + projection[12 + row]
      for (let row = 0; row < 4; row++) matrix[12 + row] = at(forest.origin[0], forest.origin[1], 0, row)
      const ground = heights ? (map.queryTerrainElevation(centre) ?? 0) : 0
      const centreDepth = at(mercatorX(centre.lng), mercatorY(centre.lat), ground * metre, 3)

      gl.useProgram(program)
      gl.uniformMatrix4fv(uniforms.get('matrix')!, false, matrix)
      const [cosB, sinB] = [Math.cos(bearing * RAD), Math.sin(bearing * RAD)]
      const [cosP, sinP] = [Math.cos(pitch * RAD), Math.sin(pitch * RAD)]
      gl.uniform2f(uniforms.get('right')!, cosB, sinB)
      gl.uniform3f(uniforms.get('up')!, sinB * cosP, -cosB * cosP, sinP)
      gl.uniform1f(uniforms.get('metre')!, metre)
      gl.uniform1f(uniforms.get('heights')!, heights)
      gl.uniform1f(uniforms.get('least')!, LEAST_PIXELS * metresPerPixel)
      gl.uniform1f(uniforms.get('centre')!, centreDepth)
      gl.uniform1f(uniforms.get('shown')!, shown >= 1 ? 1.2 : shown)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform1i(uniforms.get('trees')!, 0)
      if (heights) {
        gl.enable(gl.DEPTH_TEST)
        gl.depthFunc(gl.LEQUAL)
      } else gl.disable(gl.DEPTH_TEST)
      gl.depthMask(false)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.disable(gl.CULL_FACE)
      gl.bindVertexArray(vao)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sorted!.count)
      gl.bindVertexArray(null)
    },
    onRemove(_map, context) {
      const gl = context as WebGL2RenderingContext
      for (const buffer of buffers) gl.deleteBuffer(buffer)
      gl.deleteVertexArray(vao)
      gl.deleteTexture(texture)
      gl.deleteProgram(program)
      buffers = []
      program = vao = texture = map = null
    },
  }
}
