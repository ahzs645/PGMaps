import { BufferGeometry, Color, Float32BufferAttribute, Points, ShaderMaterial } from 'three'
import type { CityData, XY, Utility } from './sceneData'
import {
  NETWORKS,
  networkOf,
  drawnDepth,
  networks,
  undatedMainColour,
  isUnderground,
  type CityLayer,
  type Selection,
  type View,
} from './cityModel'
import { placeCategories, placeLayer, placeKeys } from './placeLayers'
import { pictureColour } from '@/lib/theme/picture'
import { cutaway, FADED, type CityUniforms, type Ground } from './terrain'
import { ribbonPicking } from './ribbonPicking'
import { ribbon } from './ribbon'
import { connectionRibbons } from './connections/ribbons'
import type { Connections } from './connections'
import { fixturePoints } from './fixtures/points'

/** The mains of one network. A run keeps its index in the city sheet, which picking returns. */
function runs(data: CityData, ground: Ground, common: CityUniforms, kind: Utility) {
  const mains = data.mains.flatMap((main, id) =>
    networkOf(main) === kind ? [{ id, path: main.path, year: main.year, depth: drawnDepth(main) }] : [],
  )
  return { kind, ...ribbon(mains, ground, common, NETWORKS[kind]) }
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
  const connections = connectionRibbons(ground, common)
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
    tiled: pipes.map((p) => p.mesh),
    /** Lines read from a public service once their row is switched on. */
    connections: connections.group,
    connect(lines: Connections) {
      connections.update(lines)
    },
    disposeConnections() {
      connections.dispose()
    },
    pickRibbon: ribbonPicking(pipes),
    resize(w: number, h: number, scale: number) {
      fixtures?.resize(scale)
      connections.resize(w, h)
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
      connections.setLight(light)
    },
    show(view: View, pick: Selection | null, focus: CityLayer | null) {
      for (const p of pipes) {
        p.mesh.visible = view.mode !== 'surface' && view.shown[p.kind]
        p.uniforms.installed.value = view.installed ?? 0
        p.uniforms.selectedMain.value = pick?.kind === 'main' ? pick.index : -1
        p.uniforms.dim.value = focus && focus !== p.kind ? 0.12 : 1
      }
      fixtures?.show(view.shown, focus)
      connections.show(view, focus)
      // A network's row leaves the surface as it is: the lens or the overview has already opened it.
      const fade = focus !== null && !isUnderground(focus)
      for (const p of points) {
        p.mesh.visible = view.shown[p.layer]
        p.uniforms.dim.value = fade && focus !== p.layer ? FADED : 1
        p.uniforms.swell.value = focus === p.layer ? 1.5 : 1
      }
    },
  }
}
