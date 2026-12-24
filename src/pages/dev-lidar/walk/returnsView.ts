/**
 * A hectare's returns drawn from a walk's camera (`docs/lidar-walk.md`), over nothing: WebGL 2, one draw. The camera is
 * the one the engine is sent, so the two pictures lie on each other under the wipe.
 */
import type { LiveCamera } from '@/lib/engines/liveScene'
import type { Hectare } from './hectare'

export const RETURN_COLOURS = {
  ground: [184, 163, 148],
  low: [87, 201, 192],
  tall: [221, 226, 128],
} as const
export const RETURNS_BACKDROP = '#06100f'
/** Metres above ground where low growth starts, and where it ends. */
export const RETURN_BREAKS = [0.3, 3] as const

/** The camera's view and projection as one column-major matrix over east, north and up. */
export function viewProjection(camera: LiveCamera, aspect: number, near = 0.15, far = 400): Float32Array {
  const b = (camera.bearingDegrees * Math.PI) / 180
  const p = (camera.pitchDegrees * Math.PI) / 180
  const ahead = [Math.sin(b) * Math.cos(p), Math.cos(b) * Math.cos(p), Math.sin(p)]
  const right = [Math.cos(b), -Math.sin(b), 0]
  const up = [-Math.sin(b) * Math.sin(p), -Math.cos(b) * Math.sin(p), Math.cos(p)]
  const f = 1 / Math.tan((camera.verticalFovDegrees * Math.PI) / 360)
  const dot = (v: number[]) => v.reduce((sum, n, i) => sum + n * camera.position[i], 0)
  const depth = (far + near) / (far - near)
  const out = new Float32Array(16)
  for (let i = 0; i < 3; i += 1) {
    out[i * 4] = (f / aspect) * right[i]
    out[i * 4 + 1] = f * up[i]
    out[i * 4 + 2] = depth * ahead[i]
    out[i * 4 + 3] = ahead[i]
  }
  out[12] = (-f / aspect) * dot(right)
  out[13] = -f * dot(up)
  out[14] = -depth * dot(ahead) - (2 * far * near) / (far - near)
  out[15] = -dot(ahead)
  return out
}

const rgb = (c: readonly number[]) => `vec3(${c.map((v) => (v / 255).toFixed(4)).join(',')})`
const VERTEX = `#version 300 es
uniform mat4 view; uniform float scale; uniform float most;
layout(location=0) in vec4 cm;
out vec3 colour;
void main() {
  vec4 m = cm / 100.0;
  gl_Position = view * vec4(m.xy, m.z, 1.0);
  gl_PointSize = clamp(0.035 * scale / max(gl_Position.w, 0.1), 1.3 * most / 7.0, most);
  colour = m.w < ${RETURN_BREAKS[0].toFixed(2)} ? ${rgb(RETURN_COLOURS.ground)}
    : mix(${rgb(RETURN_COLOURS.low)}, ${rgb(RETURN_COLOURS.tall)}, smoothstep(${RETURN_BREAKS[1].toFixed(2)}, 8.0, m.w));
  colour *= mix(1.0, 0.55, smoothstep(20.0, 90.0, gl_Position.w));
}`
const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 colour; out vec4 shown;
void main() {
  if (length(gl_PointCoord - 0.5) > 0.5) discard;
  shown = vec4(colour, 1.0);
}`

/** Draws `hectare` into `canvas`. The heights are from the tile's zero, `zero` metres up. Throws without WebGL 2. */
export function createReturnsView(canvas: HTMLCanvasElement, hectare: Hectare, zero: number) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true })
  if (!gl) throw new Error('Drawing the returns needs WebGL 2.')
  const program = gl.createProgram()
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) || 'The returns could not be drawn.')
  const at = (name: string) => gl.getUniformLocation(program, name)
  const uniforms = { view: at('view'), scale: at('scale'), most: at('most') }
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, hectare.points, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 4, gl.SHORT, false, 0, 0)
  const backdrop = [1, 3, 5].map((i) => parseInt(RETURNS_BACKDROP.slice(i, i + 2), 16) / 255)
  return {
    draw(camera: LiveCamera, pixelRatio: number) {
      const width = Math.round(canvas.clientWidth * pixelRatio)
      const height = Math.round(canvas.clientHeight * pixelRatio)
      if (!width || !height) return
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
      gl.viewport(0, 0, width, height)
      gl.clearColor(backdrop[0], backdrop[1], backdrop[2], 1)
      gl.enable(gl.DEPTH_TEST)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.useProgram(program)
      // Heights are kept near zero on the GPU: 32-bit floats would shake at 1,700 m.
      const [east, north, up] = camera.position
      gl.uniformMatrix4fv(
        uniforms.view,
        false,
        viewProjection({ ...camera, position: [east, north, up - zero] }, width / height),
      )
      gl.uniform1f(uniforms.scale, height / (2 * Math.tan((camera.verticalFovDegrees * Math.PI) / 360)))
      gl.uniform1f(uniforms.most, 7 * pixelRatio)
      gl.drawArrays(gl.POINTS, 0, hectare.shown)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
