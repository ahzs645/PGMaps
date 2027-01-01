import type { CustomLayerInterface } from 'maplibre-gl'

interface ColoredVertexLayerOptions {
  id: string
  /** Mercator x/y origin, subtracted in double precision before the Float32 upload. */
  origin: readonly number[]
  /** Interleaved local position.xyz and color.rgb. */
  vertices: Float32Array
  vertexShader: string
  fragmentShader: string
  primitive: 'triangles' | 'points'
  /** Fade an opaque mesh in place, keeping its buffers when hidden. */
  opacity?: () => number
  /** Translation in Mercator units without rebuilding the vertex buffer. */
  offsetZ?: () => number
  /** Half-open vertex range where the model supplies a more precise surface than the terrain. */
  replaceTerrain?: readonly [number, number] | (() => readonly [number, number])
  /** The first vertices to draw without colour, so the terrain shows there and hides what is behind. */
  hidden?: number
  /** Keep the mesh below this local Z opaque during a fade. Requires a ceiling shader uniform. */
  opaqueBelowZ?: () => number | undefined
  /** A number from 0 to 31 for each vertex, and which of them stay above `opaqueBelowZ`, one bit each. Those
   * replace the terrain only from the vertex `from` on. */
  groups?: { of: Uint8Array; kept: () => number; from?: number }
  /** More for each vertex, `size` numbers under one name, with a table of vec4 for the vertex shader to look up. */
  extra?: { name: string; size: number; values: Float32Array; table: { name: string; values: Float32Array } }
}

/** Shared GPU lifetime for the LiDAR point and roof renderers; geometry and shaders stay with each tool. */
export function coloredVertexLayer({
  id,
  origin,
  vertices,
  vertexShader,
  fragmentShader,
  primitive,
  opacity,
  offsetZ,
  replaceTerrain,
  hidden = 0,
  opaqueBelowZ,
  groups,
  extra,
}: ColoredVertexLayerOptions): CustomLayerInterface {
  let program: WebGLProgram | null = null
  let buffer: WebGLBuffer | null = null
  let extraBuffer: WebGLBuffer | null = null
  let groupBuffer: WebGLBuffer | null = null
  let kept: WebGLUniformLocation | null = null
  let vao: WebGLVertexArrayObject | null = null
  let matrixLocation: WebGLUniformLocation | null = null
  let ceiling: WebGLUniformLocation | null = null
  const matrix = new Float32Array(16)
  const release = (gl: WebGL2RenderingContext) => {
    if (buffer) gl.deleteBuffer(buffer)
    if (extraBuffer) gl.deleteBuffer(extraBuffer)
    if (groupBuffer) gl.deleteBuffer(groupBuffer)
    if (vao) gl.deleteVertexArray(vao)
    if (program) gl.deleteProgram(program)
    buffer = null
    extraBuffer = null
    groupBuffer = null
    vao = null
    program = null
    matrixLocation = null
  }
  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, context) {
      const gl = context as WebGL2RenderingContext
      const shaders: WebGLShader[] = []
      const compile = (type: number, source: string) => {
        const shader = gl.createShader(type)
        if (!shader) throw Error('Could not allocate a LiDAR shader')
        shaders.push(shader)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error(gl.getShaderInfoLog(shader) ?? 'LiDAR shader failed')
        return shader
      }
      try {
        const vertex = compile(gl.VERTEX_SHADER, vertexShader)
        const fragment = compile(gl.FRAGMENT_SHADER, fragmentShader)
        program = gl.createProgram()
        if (!program) throw Error('Could not allocate a LiDAR shader program')
        gl.attachShader(program, vertex)
        gl.attachShader(program, fragment)
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
          throw Error(gl.getProgramInfoLog(program) ?? 'LiDAR shader link failed')
        vao = gl.createVertexArray()
        buffer = gl.createBuffer()
        if (!vao || !buffer) throw Error('Could not allocate a LiDAR vertex buffer')
        gl.bindVertexArray(vao)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
        for (const [name, offset] of [
          ['position', 0],
          ['color', 12],
        ] as const) {
          const location = gl.getAttribLocation(program, name)
          gl.enableVertexAttribArray(location)
          gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset)
        }
        if (extra) {
          extraBuffer = gl.createBuffer()
          if (!extraBuffer) throw Error('Could not allocate a LiDAR vertex buffer')
          gl.bindBuffer(gl.ARRAY_BUFFER, extraBuffer)
          gl.bufferData(gl.ARRAY_BUFFER, extra.values, gl.STATIC_DRAW)
          const location = gl.getAttribLocation(program, extra.name)
          gl.enableVertexAttribArray(location)
          gl.vertexAttribPointer(location, extra.size, gl.FLOAT, false, 0, 0)
          gl.useProgram(program)
          gl.uniform4fv(gl.getUniformLocation(program, extra.table.name), extra.table.values)
        }
        if (groups) {
          groupBuffer = gl.createBuffer()
          if (!groupBuffer) throw Error('Could not allocate a LiDAR vertex buffer')
          gl.bindBuffer(gl.ARRAY_BUFFER, groupBuffer)
          gl.bufferData(gl.ARRAY_BUFFER, groups.of, gl.STATIC_DRAW)
          const location = gl.getAttribLocation(program, 'part')
          gl.enableVertexAttribArray(location)
          gl.vertexAttribPointer(location, 1, gl.UNSIGNED_BYTE, false, 0, 0)
          kept = gl.getUniformLocation(program, 'kept')
        }
        matrixLocation = gl.getUniformLocation(program, 'matrix')
        if (opaqueBelowZ) ceiling = gl.getUniformLocation(program, 'ceiling')
      } catch (error) {
        release(gl)
        // Added as the graphics context went: nothing is wrong with the layer, and the map adds it again on the next one.
        if (gl.isContextLost()) return
        throw error
      } finally {
        for (const shader of shaders) gl.deleteShader(shader)
        gl.bindVertexArray(null)
      }
    },
    render(context, args) {
      if (!program || !vao) return
      const alpha = opacity?.() ?? 1
      const cut = alpha < 1 ? opaqueBelowZ?.() : undefined
      if (alpha <= 0 && cut === undefined) return
      const gl = context as WebGL2RenderingContext
      const projection = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
      if (!projection) return
      const z = offsetZ?.() ?? 0
      for (let i = 0; i < 16; i++) matrix[i] = projection[i]
      for (let row = 0; row < 4; row++)
        matrix[12 + row] =
          projection[row] * origin[0] + projection[4 + row] * origin[1] + projection[8 + row] * z + projection[12 + row]
      gl.useProgram(program)
      gl.uniformMatrix4fv(matrixLocation, false, matrix)
      if (groups && kept) gl.uniform1ui(kept, groups.kept())
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(true)
      gl.disable(gl.CULL_FACE)
      gl.bindVertexArray(vao)
      const mode = primitive === 'triangles' ? gl.TRIANGLES : gl.POINTS
      const surfaceDepth = () => {
        if (!replaceTerrain && !hidden) return
        gl.colorMask(false, false, false, false)
        if (replaceTerrain) {
          // Replace coarse terrain depth only at pixels covered by these faces.
          // The normal draw still resolves the nearest face of the entire mesh.
          gl.depthFunc(gl.ALWAYS)
          const [first, end] = typeof replaceTerrain === 'function' ? replaceTerrain() : replaceTerrain
          const between = groups?.from ?? first
          if (groups && kept && between > first) {
            // Above the cut the ground still hides these where it is higher.
            gl.uniform1ui(kept, 0)
            gl.drawArrays(mode, first, between - first)
            gl.uniform1ui(kept, groups.kept())
          }
          gl.drawArrays(mode, Math.max(first, between), end - Math.max(first, between))
          gl.depthFunc(gl.LEQUAL)
        }
        if (hidden) gl.drawArrays(mode, 0, hidden)
        gl.colorMask(true, true, true, true)
      }
      const drawMesh = () => gl.drawArrays(mode, hidden, vertices.length / 6 - hidden)
      // Draw the lower part first so fading the roof reveals the same
      // geometry that remains after the transition, using the same VAO.
      if (cut !== undefined) {
        gl.uniform1f(ceiling, cut)
        surfaceDepth()
        gl.disable(gl.BLEND)
        drawMesh()
        if (alpha <= 0) {
          gl.bindVertexArray(null)
          return
        }
      }
      if (ceiling) gl.uniform1f(ceiling, 1e20)
      surfaceDepth()
      if (alpha < 1) {
        // Blend only the nearest face. Otherwise every wall behind it shows through the roof.
        gl.colorMask(false, false, false, false)
        drawMesh()
        gl.colorMask(true, true, true, true)
        gl.enable(gl.BLEND)
        gl.blendColor(0, 0, 0, alpha)
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
      } else gl.disable(gl.BLEND)
      drawMesh()
      if (alpha < 1) gl.blendColor(0, 0, 0, 0)
      gl.bindVertexArray(null)
    },
    onRemove(_map, context) {
      release(context as WebGL2RenderingContext)
    },
  }
}
