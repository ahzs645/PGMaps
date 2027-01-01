import type { CustomLayerInterface } from 'maplibre-gl'
import { coloredVertexLayer } from './coloredVertexLayer'
import { localFrame, type Position } from './sceneCamera'

export type RGB = [number, number, number]

/** A pattern over the vertices' colours. `values` holds for each vertex its place on its face, in metres, and which
 * row of `table` it takes. `shader` is GLSL with `vec3 pattern(vec3 tint, vec2 place, vec4 row)`. */
export interface SurfacePattern {
  values: Float32Array
  table: Float32Array
  shader: string
}

export function sceneLayer(
  id: string,
  centre: Position,
  values: Float32Array,
  pointSize = 0,
  {
    opacity,
    offsetMetres,
    replaceTerrain,
    hidden,
    opaqueBelowMetres,
    verticalUnit,
    groups,
    surface,
    slopeBias,
  }: {
    opacity?: () => number
    offsetMetres?: () => number
    replaceTerrain?: readonly [number, number] | (() => readonly [number, number])
    hidden?: number
    opaqueBelowMetres?: () => number | undefined
    /** The part of the scene that each vertex belongs to, below 32, and those that `opaqueBelowMetres` does not cut, one
     * bit each. The parts from `ends` on are closed sides: only there above the cut, and while they are kept. */
    groups?: { of: Uint8Array; ends: number; kept: () => number; from?: number }
    /** Mercator units per metre when a model uses a distinct altitude scale. */
    verticalUnit?: number
    surface?: SurfacePattern
    /** Puts each face back by its own change of depth over a pixel. Without it, a thin beam under a roof speckles the
     * roof where the camera looks along the beam's side. */
    slopeBias?: boolean
  } = {},
) {
  const parted = !!groups && !!opaqueBelowMetres
  const { origin, unit: horizontalUnit } = localFrame(centre)
  const unit = verticalUnit ?? horizontalUnit
  const layer = coloredVertexLayer({
    id,
    origin: [origin.x, origin.y, 0],
    vertices: values,
    opacity,
    replaceTerrain,
    hidden,
    opaqueBelowZ:
      opaqueBelowMetres &&
      (() => {
        const altitude = opaqueBelowMetres()
        return altitude === undefined ? undefined : altitude * unit
      }),
    groups: parted ? groups : undefined,
    offsetZ: offsetMetres && (() => offsetMetres() * unit),
    primitive: pointSize ? 'points' : 'triangles',
    extra: surface && {
      name: 'surface',
      size: 3,
      values: surface.values,
      table: { name: 'looks', values: surface.table },
    },
    vertexShader: `#version 300 es
      in vec3 position; in vec3 color; uniform mat4 matrix; out vec3 tint;
      ${opaqueBelowMetres ? 'out float elevation;' : ''}
      ${parted ? 'in float part; flat out uint bit;' : ''}
      ${surface ? `in vec3 surface; uniform vec4 looks[${surface.table.length / 4}]; out vec2 place; flat out vec4 look;` : ''}
      void main(){
        ${surface ? 'place=surface.xy;look=looks[int(surface.z+.5)];' : ''}
        ${opaqueBelowMetres ? 'elevation=position.z;' : ''}
        ${parted ? 'bit=1u<<uint(part+.5);' : ''}
        gl_Position=matrix*vec4(position,1.);tint=color;gl_PointSize=${((pointSize || 1) * devicePixelRatio).toFixed(2)};
      }`,
    fragmentShader: `#version 300 es
      precision highp float; in vec3 tint; out vec4 result;
      ${opaqueBelowMetres ? 'in float elevation; uniform float ceiling;' : ''}
      ${parted ? 'flat in uint bit; uniform highp uint kept;' : ''}
      ${surface ? `in vec2 place; flat in vec4 look; ${surface.shader}` : ''}
      void main(){
        ${
          parted
            ? `bool above=elevation>ceiling; if(bit>=${groups.ends >= 32 ? '0xffffffffu' : `${2 ** groups.ends}u`}?!above||(kept&bit)==0u:above&&(kept&bit)==0u)discard;`
            : opaqueBelowMetres
              ? 'if(elevation>ceiling)discard;'
              : ''
        }
        ${pointSize ? 'vec2 d=gl_PointCoord-0.5;if(dot(d,d)>.25)discard;' : ''}
        result=vec4(${surface ? 'pattern(tint,place,look)' : 'tint'},1.);
      }`,
  })
  if (!slopeBias) return layer
  const draw = layer.render.bind(layer)
  layer.render = (gl, args) => {
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(1, 0)
    draw(gl, args)
    gl.polygonOffset(0, 0)
    gl.disable(gl.POLYGON_OFFSET_FILL)
  }
  return layer
}

/** Round off projection depth at the far plane. In plan, keep height only for occlusion. */
export function sceneProjection(layer: CustomLayerInterface, unit: number, plan: boolean, depth = 800) {
  const draw = layer.render.bind(layer)
  layer.render = (gl, args) => {
    const m = new Float64Array(args.defaultProjectionData.mainMatrix) as typeof args.defaultProjectionData.mainMatrix
    for (let k = 2; k < 16; k += 4) m[k] *= 0.8
    if (plan) {
      m[8] = m[9] = m[11] = 0
      m[2] = m[6] = m[14] = 0
      m[10] = -m[15] / (unit * depth)
    }
    draw(gl, { ...args, defaultProjectionData: { ...args.defaultProjectionData, mainMatrix: m } })
  }
  return layer
}

/** Regular south-to-north elevation grid with independently supplied corner colours. */
export function terrainVertices(
  n: number,
  step: number,
  unit: number,
  height: (k: number) => number,
  color: (k: number) => RGB | null,
  omit?: (east: number, north: number) => boolean,
) {
  const vertices = new Float32Array((n - 1) ** 2 * 36)
  const grid = new Float32Array(n * n * 6)
  const valid = new Uint8Array(n * n)
  const half = ((n - 1) * step) / 2
  for (let k = 0; k < n * n; k++) {
    const c = color(k),
      z = height(k)
    if (!c || !Number.isFinite(z)) continue
    valid[k] = 1
    grid.set(
      [
        ((k % n) * step - half) * unit,
        (half - Math.floor(k / n) * step) * unit,
        z * unit,
        c[0] / 255,
        c[1] / 255,
        c[2] / 255,
      ],
      6 * k,
    )
  }
  let p = 0
  const write = (k: number) => {
    for (let i = k * 6; i < k * 6 + 6; i++) vertices[p++] = grid[i]
  }
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const k = j * n + i
      if (
        !valid[k] ||
        !valid[k + 1] ||
        !valid[k + n] ||
        !valid[k + n + 1] ||
        omit?.((i + 0.5) * step - half, (j + 0.5) * step - half)
      )
        continue
      write(k)
      write(k + 1)
      write(k + n + 1)
      write(k)
      write(k + n + 1)
      write(k + n)
    }
  return vertices.subarray(0, p)
}

export { returnVertices } from './returnVertices'
