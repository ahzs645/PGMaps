/**
 * The live map's hatch drawn by the GPU from the ground (`shaderHatch.ts`), a trial beside the
 * worker's tiles: a MapLibre custom layer, Web Mercator only. Each frame it first marks where ink
 * may go (the land, and the coverage when there is one) in a mask of its own, by inverting stencil
 * bits over the rings' fans in its own framebuffer, so it never touches the map's stencil, which
 * MapLibre keeps its tile clipping in. Then one quad over the view is hatched where the mask says.
 */
import { useEffect, useMemo, useRef } from 'react'
import type * as MapLibreGL from 'maplibre-gl'
import type { HatchTileAreas, OrganicHatchRecipe } from '@pgmaps/geo-toolkit/patterns'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import {
  HATCH_FRAGMENT,
  HATCH_VERTEX,
  MASK_FRAGMENT,
  MASK_VERTEX,
  hatchOctave,
  levelOrigin,
  mercator,
  ringFans,
  shaderHatchParams,
  type RingFans,
  type ShaderHatchParams,
} from '@/lib/illustratedMap/shaderHatch'

export interface ShaderHatchLayerProps {
  id: string
  recipe: OrganicHatchRecipe
  areas: HatchTileAreas
  layerOrder?: number
  visible?: boolean
}

interface Fans {
  origin: [number, number]
  land: RingFans
  coverage: RingFans[] | null
  bounds: [number, number, number, number]
}

/** The areas as fans about the land's middle; the coverage, when given, about the same point. */
function areaFans(areas: HatchTileAreas): Fans {
  const box = ringFans(areas.land, [0, 0]).bounds
  const origin: [number, number] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
  const land = ringFans(areas.land, origin)
  const coverage = areas.coverage?.map((polygon) => ringFans(polygon, origin)) ?? null
  let bounds = land.bounds
  if (coverage?.length) {
    const c = coverage.map((fans) => fans.bounds)
    const cover: [number, number, number, number] = [
      Math.min(...c.map((b) => b[0])),
      Math.min(...c.map((b) => b[1])),
      Math.max(...c.map((b) => b[2])),
      Math.max(...c.map((b) => b[3])),
    ]
    bounds = [
      Math.max(bounds[0], cover[0]),
      Math.max(bounds[1], cover[1]),
      Math.min(bounds[2], cover[2]),
      Math.min(bounds[3], cover[3]),
    ]
  }
  return { origin, land, coverage, bounds }
}

/** `projection × translate(x, y)`, worked in doubles and handed to the GPU as floats. */
function translated(projection: ArrayLike<number>, x: number, y: number): Float32Array {
  const out = new Float32Array(16)
  for (let i = 0; i < 16; i++) out[i] = projection[i]
  for (let r = 0; r < 4; r++) out[12 + r] = projection[r] * x + projection[4 + r] * y + projection[12 + r]
  return out
}

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, source)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader failed')
    return s
  }
  const program = gl.createProgram()!
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link failed')
  return program
}

interface Mesh {
  vao: WebGLVertexArrayObject
  buffers: WebGLBuffer[]
  count: number
}

function fanMesh(gl: WebGL2RenderingContext, program: WebGLProgram, fans: RingFans): Mesh {
  const vao = gl.createVertexArray()!
  gl.bindVertexArray(vao)
  const positions = gl.createBuffer()!
  gl.bindBuffer(gl.ARRAY_BUFFER, positions)
  gl.bufferData(gl.ARRAY_BUFFER, fans.positions, gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(program, 'a_pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const indices = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, fans.indices, gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  return { vao, buffers: [positions, indices], count: fans.indices.length }
}

/** The layer itself; `state` is read each frame, so new settings need only a repaint. */
function shaderHatchCustomLayer(
  id: string,
  map: MapLibreGL.Map,
  state: { params: ShaderHatchParams; fans: Fans; fansVersion: number },
): MapLibreGL.CustomLayerInterface {
  let gl: WebGL2RenderingContext
  let maskProgram: WebGLProgram
  let hatchProgram: WebGLProgram
  let quad: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer }
  let meshes: { version: number; land: Mesh; coverage: Mesh[] } | null = null
  let target: {
    fbo: WebGLFramebuffer
    texture: WebGLTexture
    stencil: WebGLRenderbuffer
    w: number
    h: number
  } | null = null
  let uniforms: Record<string, WebGLUniformLocation | null> = {}
  /** Whether this frame has anything to hatch; set in `prerender`, read in `render`. */
  let quadCorners: Float32Array | null = null
  let quadMatrix: Float32Array | null = null

  const dropMeshes = () => {
    if (!meshes) return
    for (const mesh of [meshes.land, ...meshes.coverage]) {
      gl.deleteVertexArray(mesh.vao)
      for (const buffer of mesh.buffers) gl.deleteBuffer(buffer)
    }
    meshes = null
  }
  const ensureMeshes = () => {
    if (meshes?.version === state.fansVersion) return meshes
    dropMeshes()
    meshes = {
      version: state.fansVersion,
      land: fanMesh(gl, maskProgram, state.fans.land),
      coverage: state.fans.coverage?.map((fans) => fanMesh(gl, maskProgram, fans)) ?? [],
    }
    return meshes
  }
  const ensureTarget = () => {
    const w = gl.drawingBufferWidth
    const h = gl.drawingBufferHeight
    if (target && target.w === w && target.h === h) return target
    if (target) {
      gl.deleteFramebuffer(target.fbo)
      gl.deleteTexture(target.texture)
      gl.deleteRenderbuffer(target.stencil)
    }
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    const stencil = gl.createRenderbuffer()!
    gl.bindRenderbuffer(gl.RENDERBUFFER, stencil)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil)
    target = { fbo, texture, stencil, w, h }
    return target
  }

  return {
    id,
    type: 'custom',
    renderingMode: '2d',
    onAdd(_map, context) {
      gl = context as WebGL2RenderingContext
      maskProgram = compile(gl, MASK_VERTEX, MASK_FRAGMENT)
      hatchProgram = compile(gl, HATCH_VERTEX, HATCH_FRAGMENT)
      for (const name of [
        'u_matrix',
        'u_scale[0]',
        'u_scale[1]',
        'u_part[0]',
        'u_part[1]',
        'u_whole[0]',
        'u_whole[1]',
        'u_t',
        'u_strokes',
        'u_gap',
        'u_width',
        'u_lean',
        'u_leanBias',
        'u_sag',
        'u_patchShift',
        'u_seed',
        'u_color',
        'u_opacity',
        'u_mask',
      ])
        uniforms[name] = gl.getUniformLocation(hatchProgram, name)
      const vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      const buffer = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, 8 * 4, gl.DYNAMIC_DRAW)
      const loc = gl.getAttribLocation(hatchProgram, 'a_ground')
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
      gl.bindVertexArray(null)
      quad = { vao, buffer }
    },
    onRemove() {
      if (!gl) return
      dropMeshes()
      if (target) {
        gl.deleteFramebuffer(target.fbo)
        gl.deleteTexture(target.texture)
        gl.deleteRenderbuffer(target.stencil)
        target = null
      }
      gl.deleteVertexArray(quad.vao)
      gl.deleteBuffer(quad.buffer)
      gl.deleteProgram(maskProgram)
      gl.deleteProgram(hatchProgram)
      uniforms = {}
    },
    prerender(_gl, args) {
      quadCorners = null
      // The quad: the view's box met with the areas', as ground less the view's centre.
      const bounds = map.getBounds()
      const [west, north] = mercator([bounds.getWest(), bounds.getNorth()])
      const [east, south] = mercator([bounds.getEast(), bounds.getSouth()])
      const area = state.fans.bounds
      const x0 = Math.max(west, area[0])
      const y0 = Math.max(north, area[1])
      const x1 = Math.min(east, area[2])
      const y1 = Math.min(south, area[3])
      if (!(x1 > x0 && y1 > y0)) return
      const projection = args.defaultProjectionData.mainMatrix
      const [cx, cy] = mercator(map.getCenter().toArray() as [number, number])
      quadCorners = new Float32Array([x0 - cx, y0 - cy, x1 - cx, y0 - cy, x0 - cx, y1 - cy, x1 - cx, y1 - cy])
      quadMatrix = translated(projection, cx, cy)

      // The mask: bit 1 the land (even-odd), bit 2 each coverage polygon in turn; ink where both.
      const { fbo } = ensureTarget()
      const mesh = ensureMeshes()
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.disable(gl.BLEND)
      gl.disable(gl.DEPTH_TEST)
      gl.disable(gl.CULL_FACE)
      gl.colorMask(true, true, true, true)
      gl.stencilMask(0xff)
      gl.clearColor(0, 0, 0, 0)
      gl.clearStencil(0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
      gl.useProgram(maskProgram)
      gl.uniformMatrix4fv(
        gl.getUniformLocation(maskProgram, 'u_matrix'),
        false,
        translated(projection, state.fans.origin[0], state.fans.origin[1]),
      )
      gl.enable(gl.STENCIL_TEST)
      const draw = (m: Mesh) => {
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0)
      }
      gl.colorMask(false, false, false, false)
      gl.stencilMask(1)
      gl.stencilFunc(gl.ALWAYS, 0, 0xff)
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT)
      draw(mesh.land)
      if (!mesh.coverage.length) {
        gl.colorMask(true, true, true, true)
        gl.stencilFunc(gl.EQUAL, 1, 1)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP)
        draw(mesh.land)
      } else
        for (const polygon of mesh.coverage) {
          gl.colorMask(false, false, false, false)
          gl.stencilMask(2)
          gl.stencilFunc(gl.ALWAYS, 0, 0xff)
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT)
          draw(polygon)
          // Ink where both bits are set, and clear bit 2 under the whole fan for the next polygon.
          gl.colorMask(true, true, true, true)
          gl.stencilFunc(gl.EQUAL, 3, 3)
          gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO)
          draw(polygon)
        }
      gl.bindVertexArray(null)
      gl.disable(gl.STENCIL_TEST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },
    render() {
      if (!quadCorners || !quadMatrix || !target) return
      const p = state.params
      const { level, t } = hatchOctave(map.getZoom(), p.bandPx)
      const [cx, cy] = mercator(map.getCenter().toArray() as [number, number])
      gl.useProgram(hatchProgram)
      gl.uniformMatrix4fv(uniforms.u_matrix, false, quadMatrix)
      for (const [i, l] of [level - 1, level].entries()) {
        const ox = levelOrigin(cx, l)
        const oy = levelOrigin(cy, l)
        gl.uniform1f(uniforms[`u_scale[${i}]`], 2 ** l)
        gl.uniform2f(uniforms[`u_part[${i}]`], ox.part, oy.part)
        gl.uniform2i(uniforms[`u_whole[${i}]`], ox.whole, oy.whole)
      }
      gl.uniform1f(uniforms.u_t, t)
      gl.uniform1f(uniforms.u_strokes, p.strokesPerBand)
      gl.uniform1f(uniforms.u_gap, p.gap)
      gl.uniform1f(uniforms.u_width, p.strokePx * (window.devicePixelRatio || 1))
      gl.uniform1f(uniforms.u_lean, p.lean)
      gl.uniform1f(uniforms.u_leanBias, p.leanBias)
      gl.uniform1f(uniforms.u_sag, p.sag)
      gl.uniform1i(uniforms.u_patchShift, p.patchShift)
      gl.uniform1ui(uniforms.u_seed, p.seed)
      gl.uniform3f(uniforms.u_color, ...p.color)
      gl.uniform1f(uniforms.u_opacity, p.opacity)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, target.texture)
      gl.uniform1i(uniforms.u_mask, 0)
      gl.bindVertexArray(quad.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, quad.buffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, quadCorners)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.disable(gl.DEPTH_TEST)
      gl.disable(gl.STENCIL_TEST)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindVertexArray(null)
    },
  }
}

/** The shader hatch as a map layer; the recipe and areas may change without the layer being re-added. */
export default function ShaderHatchLayer({ id, recipe, areas, layerOrder, visible = true }: ShaderHatchLayerProps) {
  const { map, isLoaded } = useMap()
  const params = useMemo(() => shaderHatchParams(recipe), [recipe])
  const fans = useMemo(() => areaFans(areas), [areas])
  const state = useRef({ params, fans, fansVersion: 0 })

  useEffect(() => {
    // Changed in place: the layer holds this object.
    if (state.current.fans !== fans) {
      state.current.fans = fans
      state.current.fansVersion++
    }
    state.current.params = params
    map?.triggerRepaint()
  }, [map, params, fans])

  useEffect(() => {
    if (!map || !isLoaded) return
    if (!map.getLayer(id)) map.addLayer(shaderHatchCustomLayer(id, map, state.current))
    const unregister = registerMapLayerOrder(map, [id], layerOrder)
    return () => {
      unregister()
      if (map.getLayer(id)) map.removeLayer(id)
    }
  }, [map, isLoaded, id, layerOrder])

  useEffect(() => {
    if (!map || !isLoaded || !map.getLayer(id)) return
    map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, id, visible])

  return null
}
