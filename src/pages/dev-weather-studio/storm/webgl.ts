import type { RadarVolume } from '../radar-volume/types'
import { clipping, type Projection } from './projection'
import { fragment, vertex } from './shader'
import { HEIGHT_PALETTE, HUMIDITY_PALETTE, packVolume, PALETTE } from './transfer'
import { terrainHierarchy, type TerrainSurface } from './terrainSurface'
import type { StormSettings } from './types'

export interface RenderInput {
  volume: RadarVolume
  settings: StormSettings
  projection: Projection
  image: HTMLImageElement | HTMLCanvasElement | null
  terrain?: TerrainSurface
  gridKm: number
  interactive: boolean
  /** A daylight sky and a pale ground, for a light page. */
  light?: boolean
}

/** Full-screen ray marcher. This canvas is composited immediately with crisp, exportable 2D labels. */
export function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
  })
  if (!gl) return null

  const program = gl.createProgram()
  if (!program) throw Error('Could not create the storm renderer')
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind)
    if (!shader) throw Error('Could not create storm shader')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? 'Shader failed')
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? 'Program failed')
  gl.useProgram(program)

  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const textures: WebGLTexture[] = []
  const texture = (name: string, target: number, wrap: number = gl.CLAMP_TO_EDGE) => {
    const unit = textures.length
    const texture = gl.createTexture()
    if (!texture) throw Error('Could not allocate storm texture')
    textures.push(texture)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, texture)
    gl.uniform1i(uniform(name), unit)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap)
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap)
    return unit
  }

  // Integer-addressed samples keep float32 elevations and need no
  // optional float-linear filtering extension, including on mobile.
  const heightTexture = (name: string) => {
    const unit = texture(name, gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    return unit
  }
  const surface = heightTexture('uTerrain')
  const peaks = heightTexture('uPeaks')
  const cells = texture('uCells', gl.TEXTURE_3D)
  const map = texture('uMap', gl.TEXTURE_2D)
  const color = texture('uColor', gl.TEXTURE_2D)
  texture('uNoise', gl.TEXTURE_3D, gl.REPEAT)
  let seed = 104729
  const noise = Uint8Array.from({ length: 32 ** 3 }, () => {
    seed = (seed * 16807) % 2147483647
    return seed & 255
  })
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 32, 32, 32, 0, gl.RED, gl.UNSIGNED_BYTE, noise)

  let lastVolume: RadarVolume | undefined
  let lastStyle: StormSettings['style'] | undefined
  let lastThreshold: number | undefined
  let lastMinimum: number | undefined
  let lastImage: RenderInput['image'] | undefined
  let lastTerrain: TerrainSurface | undefined | null = null
  return {
    draw({ volume, settings, projection: p, image, gridKm, interactive, terrain, light }: RenderInput) {
      if (gl.isContextLost()) throw Error('Storm context lost')
      if (lastTerrain !== terrain) {
        gl.activeTexture(gl.TEXTURE0 + surface)
        // Always bind complete textures, even on scenes with no relief.
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R32F,
          terrain?.width ?? 1,
          terrain?.height ?? 1,
          0,
          gl.RED,
          gl.FLOAT,
          terrain?.z ?? new Float32Array(1),
        )
        const tiles = terrain && terrainHierarchy(terrain)[1]
        gl.activeTexture(gl.TEXTURE0 + peaks)
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R32F,
          tiles?.width ?? 1,
          tiles?.height ?? 1,
          0,
          gl.RED,
          gl.FLOAT,
          tiles?.maxima ?? new Float32Array(1),
        )
        gl.uniform1i(uniform('uSpan'), tiles?.span ?? 1)
        lastTerrain = terrain
      }
      gl.uniform1i(uniform('uRelief'), Number(!!terrain))
      gl.uniform2f(uniform('uElevation'), terrain?.low ?? 0, terrain?.high ?? 0)
      const satellite = !!volume.satellite
      const humidity = !!volume.atmosphere
      if (!lastVolume || !!lastVolume.satellite !== satellite || !!lastVolume.atmosphere !== humidity) {
        gl.activeTexture(gl.TEXTURE0 + color)
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          256,
          1,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          satellite ? HEIGHT_PALETTE : humidity ? HUMIDITY_PALETTE : PALETTE,
        )
      }
      if (
        lastVolume !== volume ||
        lastStyle !== settings.style ||
        lastThreshold !== settings.threshold ||
        lastMinimum !== settings.minimumTopKm
      ) {
        const data = packVolume(volume, settings.style === 'cloud', settings.threshold, settings.minimumTopKm)
        gl.activeTexture(gl.TEXTURE0 + cells)
        gl.texImage3D(
          gl.TEXTURE_3D,
          0,
          gl.RGBA8,
          volume.width,
          volume.height,
          volume.depth,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          data,
        )
        lastVolume = volume
        lastStyle = settings.style
        lastThreshold = settings.threshold
        lastMinimum = settings.minimumTopKm
      }
      if (image !== lastImage) {
        gl.activeTexture(gl.TEXTURE0 + map)
        if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
        else
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            1,
            1,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            new Uint8Array([38, 73, 97, 255]),
          )
        lastImage = image
      }
      const { min, max } = clipping(volume, settings, p)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uniform('uBuffer'), canvas.width, canvas.height)
      gl.uniform2f(uniform('uViewport'), p.width, p.height)
      gl.uniform2f(uniform('uCenter'), p.cx, p.height - p.cy)
      gl.uniform3fv(uniform('uSize'), p.size)
      gl.uniform3fv(uniform('uEye'), p.eye)
      gl.uniform3fv(uniform('uRight'), p.right)
      gl.uniform3fv(uniform('uUp'), p.up)
      gl.uniform3fv(uniform('uForward'), p.forward)
      gl.uniform3fv(uniform('uMin'), min)
      gl.uniform3fv(uniform('uMax'), max)
      gl.uniform1f(uniform('uFocus'), p.focus)
      gl.uniform1f(uniform('uFlight'), p.flightMix)
      gl.uniform1i(uniform('uLight'), Number(!!light))
      gl.uniform1f(uniform('uLimit'), interactive ? 88 : 240)
      gl.uniform1f(uniform('uThreshold'), settings.threshold)
      gl.uniform1f(uniform('uDensity'), settings.density / 100)
      gl.uniform1f(uniform('uGrid'), settings.grid ? gridKm : 0)
      gl.uniform1i(uniform('uSatellite'), Number(satellite))
      gl.uniform1i(uniform('uHumidity'), Number(humidity))
      gl.uniform1i(uniform('uPaired'), Number(!!volume.companion))
      gl.uniform1i(uniform('uTops'), Number(settings.cloudTops))
      gl.uniform1i(
        uniform('uClouds'),
        Number(satellite ? settings.satelliteStyle === 'white' : settings.style === 'cloud'),
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      for (const texture of textures) gl.deleteTexture(texture)
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
