import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three'
import type { CityData, XY, Utility } from './sceneData'
import {
  NETWORKS,
  networkOf,
  networks,
  undatedMainColour,
  isUtility,
  type CityLayer,
  type Selection,
  type View,
} from './cityModel'
import { placeCategories, placeLayer, placeKeys } from './placeLayers'
import { pictureColour } from '@/lib/theme/picture'
import { cutaway, FADED, type CityUniforms, type Ground } from './terrain'
import { ribbonPicking } from './ribbonPicking'
import { networkPath } from './networkPath'
import { fixturePoints } from './fixtures/points'

/** Each run is one batched ribbon with a constant screen width. The vertical tier is only a drawing order. */
function runs(data: CityData, ground: Ground, common: CityUniforms, kind: Utility) {
  const { colour, dash } = NETWORKS[kind]
  // Drape once per run. Knowing the segment count lets us write directly into
  // Three's final buffers without holding another copy of every vertex.
  const paths: { path: ReturnType<typeof networkPath>; id: number; year: number }[] = []
  let segments = 0
  data.mains.forEach((m, id) => {
    if (networkOf(m) !== kind) return
    const path = networkPath(ground.grid, m)
    if (path.length < 2) return
    segments += path.length - 1
    paths.push({ path, id, year: m.year ?? 0 })
  })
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
      uniform float selectedMain, distanceM, installed;
      varying vec3 at;
      varying float depth, station, pick, undated;
      void main(){
        vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.);
        vec4 b=projectionMatrix*modelViewMatrix*vec4(other,1.);
        vec2 delta=(b.xy/max(.01,b.w)-a.xy/max(.01,a.w))*canvas;
        vec2 normal=vec2(-delta.y,delta.x)/max(length(delta),.01);
        pick=1.-step(.25,abs(info.z-selectedMain));
        float pixels=clamp(2200./distanceM,1.25,5.)+pick*2.5;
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
  mesh.renderOrder = 5
  return { kind, mesh, uniforms }
}

function marks(
  points: XY[],
  ground: Ground,
  u: CityUniforms,
  type: 'places' | 'lights' | 'trees',
  layer: keyof View['shown'] = type,
  tint = '#def3fe',
  heights?: number[],
) {
  const xyz: number[] = []
  for (const p of points) xyz.push(p[0], ground.surface(p) + (type === 'places' ? 10 : type === 'trees' ? 5 : 2), p[1])
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  if (heights) geo.setAttribute('treeSize', new Float32BufferAttribute(heights, 1))
  const uniforms = {
    ...u,
    scale: { value: 1 },
    dim: { value: 1 },
    swell: { value: 1 },
    tint: { value: new Color(tint).convertLinearToSRGB() },
  }
  const mesh = new Points(
    geo,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: type !== 'places',
      uniforms,
      defines: { LAMP: type === 'lights' ? 1 : 0, TREE: type === 'trees' ? 1 : 0 },
      vertexShader: `
      uniform float scale, swell;
      #if TREE
      attribute float treeSize;
      #endif
      varying float depth;
      varying vec2 at;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        depth=-v.z;
        at=position.xz;
        gl_Position=projectionMatrix*v;
        #if TREE
        gl_PointSize=scale*clamp(treeSize*4300./depth,1.8,18.);
        #elif LAMP
        gl_PointSize=scale*clamp(8400./depth,2.8,15.);
        #else
        gl_PointSize=scale*clamp(6800./depth,4.,11.);
        #endif
        gl_PointSize*=swell;
      }`,
      fragmentShader:
        cutaway +
        `
      varying float depth;
      varying vec2 at;
      uniform vec3 tint;
      uniform float dim;
      void main(){
        vec2 delta=gl_PointCoord-.5;
        float r=length(delta)*2.;
        if(r>1.)discard;
        float fade=horizon(depth);
        #if TREE
        vec3 c=mix(mix(vec3(.1,.38,.24),vec3(.45,.93,.60),.68-delta.y),mix(vec3(.07,.34,.19),vec3(.30,.66,.42),.68-delta.y),paper);
        float a=(.5+.48*light)*(1.-.81*opening(at))*(1.-smoothstep(.65,1.,r));
        #elif LAMP
        vec3 c=mix(vec3(1.,.76,.34),vec3(.80,.45,.02),paper);
        float a=(1.-.78*light)*(1.-opening(at)*.55)*(1.-smoothstep(.1,1.,r));
        #else
        vec3 c=mix(mix(tint*.24,mix(tint,vec3(1.),.82),paper),tint,step(.42,r));
        float a=.97;
        #endif
        gl_FragColor=vec4(c,a*fade*dim);
      }`,
    }),
  )
  mesh.renderOrder = 8
  return { mesh, uniforms, layer, tint }
}

export function cityNetworks(data: CityData, ground: Ground, common: CityUniforms) {
  const pipes = networks.map((kind) => runs(data, ground, common, kind))
  const fixtures = data.fixtures ? fixturePoints(data.fixtures, ground, common) : null
  const points = [
    marks(data.lights, ground, common, 'lights'),
    marks(
      data.trees.map((t) => t.at),
      ground,
      common,
      'trees',
      'trees',
      undefined,
      data.trees.map((t) => (t.height === null ? 1 : Math.min(2, Math.max(0.55, t.height / 8)))),
    ),
    ...placeKeys.map((key) =>
      marks(
        data.places.filter((p) => placeLayer(p) === key).map((p) => p.at),
        ground,
        common,
        'places',
        key,
        placeCategories[key].colour,
      ),
    ),
  ]
  return {
    objects: [...pipes, ...points, ...(fixtures ? [fixtures] : [])].map((p) => p.mesh),
    pickRibbon: ribbonPicking(pipes),
    resize(w: number, h: number, scale: number) {
      fixtures?.resize(scale)
      for (const p of pipes) p.uniforms.canvas.value.set(w, h)
      for (const p of points) p.uniforms.scale.value = scale
    },
    setLight(light: boolean) {
      const paint = (uniform: { value: Color }, colour: string) =>
        uniform.value.set(pictureColour(colour, light)).convertLinearToSRGB()
      for (const { kind, uniforms } of pipes) {
        paint(uniforms.tint, NETWORKS[kind].colour)
        paint(uniforms.undatedTint, undatedMainColour)
      }
      for (const { uniforms, tint } of points) paint(uniforms.tint, tint)
      fixtures?.setLight(light)
    },
    show(view: View, pick: Selection | null, focus: CityLayer | null) {
      for (const p of pipes) {
        p.mesh.visible = view.mode !== 'surface' && view.shown[p.kind]
        p.uniforms.installed.value = view.installed ?? 0
        p.uniforms.selectedMain.value = pick?.kind === 'main' ? pick.index : -1
        p.uniforms.dim.value = focus && focus !== p.kind ? 0.12 : 1
      }
      fixtures?.show(view.shown, focus)
      // A network's row leaves the surface as it is: the lens or the overview has already opened it.
      const fade = focus !== null && !isUtility(focus)
      for (const p of points) {
        p.mesh.visible = view.shown[p.layer]
        p.uniforms.dim.value = fade && focus !== p.layer ? FADED : 1
        p.uniforms.swell.value = focus === p.layer ? 1.5 : 1
      }
    },
  }
}
