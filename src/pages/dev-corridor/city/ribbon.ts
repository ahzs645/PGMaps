import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
} from 'three'
import type { XY } from './sceneData'
import { undatedMainColour } from './cityModel'
import { cutaway, type CityUniforms, type Ground } from './terrain'
import { below, drapedPath } from './networkPath'
import { drawInTiles } from './tiles'

export interface RibbonRun {
  id: number
  path: XY[]
  /** Null leaves the run grey on the installation timeline. */
  year: number | null
  /** Metres below the drawn ground at each end, for a run that has its own. */
  depth?: readonly [number, number]
}
interface RibbonStyle {
  colour: string
  /** Dash length in metres, 0 for a solid line. */
  dash: number
  /** Metres below the drawn ground for a run without its own: a drawing order, never a depth. */
  level: number
  /** Share of a main's width. */
  width?: number
  /** Drawn after what has a lower one. */
  order?: number
}

/** Runs in one batched ribbon with a constant screen width. Without a depth of its own, a run's
 * vertical tier is only a drawing order. */
export function ribbon(
  runs: Iterable<RibbonRun>,
  ground: Ground,
  common: CityUniforms,
  { colour, dash, level, width = 1, order = 5 }: RibbonStyle,
) {
  // Drape once per run. Knowing the segment count lets us write directly into
  // Three's final buffers without holding another copy of every vertex.
  const paths: { path: ReturnType<typeof drapedPath>; id: number; year: number }[] = []
  let segments = 0
  for (const { path: line, id, year, depth } of runs) {
    const path = drapedPath(ground.grid, line, below(depth ?? [level, level]))
    if (path.length < 2) continue
    segments += path.length - 1
    paths.push({ path, id, year: year ?? 0 })
  }
  const vertices = segments * 4
  const xyz = new Float32BufferAttribute(vertices * 3, 3)
  const other = new Float32BufferAttribute(vertices * 3, 3)
  const info = new Float32BufferAttribute(vertices * 4, 4)
  // WebGL reserves index 65535 for primitive restart.
  const index = vertices > 65535 ? new Uint32Array(segments * 6) : new Uint16Array(segments * 6)
  let first = 0,
    offset = 0
  for (const { path, id, year } of paths) {
    let station = 0
    for (let i = 1; i < path.length; i++) {
      const start = path[i - 1],
        end = path[i],
        d = Math.hypot(start[0] - end[0], start[2] - end[2])
      // Each endpoint has two corners with opposite screen offsets. Zero marks an unknown year.
      for (let corner = 0; corner < 4; corner++) {
        const a = corner < 2 ? start : end
        const b = corner < 2 ? end : start
        xyz.setXYZ(first + corner, a[0], a[1], a[2])
        other.setXYZ(first + corner, b[0], b[1], b[2])
        info.setXYZW(
          first + corner,
          corner === 0 || corner === 3 ? -1 : 1,
          corner < 2 ? station : station + d,
          id,
          year,
        )
      }
      station += d
      index.set([first, first + 1, first + 2, first + 2, first + 1, first + 3], offset)
      first += 4
      offset += 6
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', xyz)
  geo.setAttribute('other', other)
  geo.setAttribute('info', info)
  geo.setIndex(new BufferAttribute(index, 1))
  const uniforms = {
    ...common,
    canvas: { value: new Vector2() },
    selectedMain: { value: -1 },
    installed: { value: 0 },
    dim: { value: 1 },
    width: { value: width },
    period: { value: dash },
    tint: { value: new Color(colour).convertLinearToSRGB() },
    undatedTint: { value: new Color(undatedMainColour).convertLinearToSRGB() },
  }
  const mesh = new Mesh(
    geo,
    new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
      uniforms,
      vertexShader: `
      attribute vec3 other;
      attribute vec4 info;
      uniform vec2 canvas;
      uniform float selectedMain, distanceM, installed, width;
      varying vec3 at;
      varying float depth, station, pick, undated;
      void main(){
        vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.);
        vec4 b=projectionMatrix*modelViewMatrix*vec4(other,1.);
        vec2 delta=(b.xy/max(.01,b.w)-a.xy/max(.01,a.w))*canvas;
        vec2 normal=vec2(-delta.y,delta.x)/max(length(delta),.01);
        pick=1.-step(.25,abs(info.z-selectedMain));
        float pixels=clamp(2200./distanceM,1.25,5.)*width+pick*2.5;
        a.xy+=normal*info.x*pixels*a.w/canvas;
        // The slider changes one uniform, clipping whole runs before rasterization.
        gl_Position=installed>0. && info.w>installed ? vec4(2.,2.,2.,1.) : a;
        undated=installed>0. && info.w==0. ? 1. : 0.;
        station=info.y;
        at=position;
        depth=a.w;
      }`,
      fragmentShader:
        cutaway +
        `
      varying vec3 at;
      varying float depth, station, pick, undated;
      uniform vec3 tint,undatedTint;
      uniform float dim,period;
      void main(){
        float show=opening(at.xz)*horizon(depth);
        if(show<.015)discard;
        float dash=1.;
        if(period>.1){
          float stepM=max(period,distanceM*.006);
          dash=mix(.24,1.,1.-step(.67,fract(station/stepM)));
        }
        vec3 colour=mix(tint,undatedTint,undated);
        gl_FragColor=vec4(mix(colour,mix(vec3(1.,.97,.78),vec3(.78,.32,0.),paper),pick),show*mix(dim*dash,1.,pick));
      }`,
    }),
  )
  mesh.renderOrder = order
  drawInTiles(mesh, 3)
  return { mesh, uniforms }
}
