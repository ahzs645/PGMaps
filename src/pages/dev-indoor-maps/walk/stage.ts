/**
 * The first-person view's own picture, for when no engine draws it: the same parts in the light that was chosen, with
 * the sun's shadows round the viewer. It is loaded on demand, as it brings three.js.
 */
import * as THREE from 'three'
import { gateFaces, type FoldingGate, type GatePart } from '@/lib/foldingGate/foldingGate'
import type { LensShift } from '@/lib/photoMatching/photoPose'
import type { ResolvedLight } from '@/lib/engines/conditions'
import { GROUND_PERIOD } from '../groundTextures'
import { patternShader } from '../materialPatterns'
import type { Theatre } from '../hallFrames'
import { inSeason } from '../outsideGroups'
import { groundPicture } from './groundPictures'
import type { Footprint } from './footprint'
import { lampsBeside, lampsBurn, lampStrength, LAMP_COLOUR, LAMP_FIELDS, LAMP_REACH, LOW_LAMP } from './lamps'
import { dropAt, type OutdoorsDrop } from './outdoorsDrop'
import { NO_SEAT, seatShows, tablesShown } from './seats'
import type { Solid } from './solid'
import type { Looking } from './walker'
import { drawnAs } from './trees'
import { TREE_FIELDS, type World } from './world'

/** Metres: how far round the viewer the sun's shadows reach, and how far they walk before it is worked out anew. */
const SHADED = 70
const AGAIN = 6
/** The size of the squares that a large part is drawn in, so that what is behind the viewer costs nothing. */
const TILE = 96

/** Keeps what the graphics card has to be told to let go of. */
type Keep = <T extends { dispose: () => void }>(one: T) => T

/** The corners and normals of the posts or the panes of some gates, always as many in the same order. */
function gateCorners(gates: readonly FoldingGate[], part: GatePart, open: number) {
  const faces = gates.flatMap((gate) => gateFaces(gate, open)).filter((face) => face.part === part)
  const positions = new Float32Array(18 * faces.length)
  const normals = new Float32Array(18 * faces.length)
  faces.forEach(({ corners, normal: [nx, nz, ny] }, i) =>
    [0, 1, 2, 0, 2, 3].forEach((c, k) => {
      const [x, z, up] = corners[c]
      positions.set([x, up, z], 18 * i + 3 * k)
      normals.set([nx, ny, nz], 18 * i + 3 * k)
    }),
  )
  return { positions, normals }
}

/** Cells of a part's triangles, each with its own list of corners over the same numbers. */
function* tiles({ positions, indices, ones }: Solid): Generator<Uint32Array> {
  // The seats stay whole, so that a seat is known by its triangles.
  if (indices.length < 30_000 || ones) return yield indices
  const cells = new Map<number, number[]>()
  for (let i = 0; i < indices.length; i += 3) {
    const at = 3 * indices[i]
    const key = Math.floor(positions[at] / TILE) * 4096 + Math.floor(positions[at + 2] / TILE)
    let list = cells.get(key)
    if (!list) cells.set(key, (list = []))
    list.push(indices[i], indices[i + 1], indices[i + 2])
  }
  for (const list of cells.values()) yield Uint32Array.from(list)
}

/** The ball round what `index` names: the attributes are shared, so three's own would take in the whole campus. */
function ball(positions: Float32Array, index: Uint32Array) {
  const box = new THREE.Box3()
  const point = new THREE.Vector3()
  for (const i of index) box.expandByPoint(point.fromArray(positions, 3 * i))
  return box.getBoundingSphere(new THREE.Sphere())
}

/** Vertex colours as they are on the screen, with the material's pattern over them where there is one. */
function painted(surface?: Solid['surface']) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    if (surface) shader.uniforms.looks = { value: surface.table }
    const table = surface ? `uniform vec4 looks[${surface.table.length / 4}];` : ''
    shader.vertexShader =
      `attribute vec3 paint; varying vec3 vPaint;
      ${surface ? `attribute vec3 surface; ${table} varying vec2 vPlace; flat varying vec4 vLook;` : ''}\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPaint=paint; ${surface ? 'vPlace=surface.xy;vLook=looks[int(surface.z+.5)];' : ''}`,
      )
    shader.fragmentShader =
      `varying vec3 vPaint; ${surface ? `varying vec2 vPlace; flat varying vec4 vLook; ${patternShader}` : ''}\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `vec3 tint=${surface ? 'pattern(vPaint,vPlace,vLook)' : 'vPaint'};
        diffuseColor.rgb*=pow(clamp(tint,0.,1.),vec3(2.2));`,
      )
  }
  material.customProgramCacheKey = () => 'walk-' + (surface ? surface.table.length : 'plain')
  return material
}

/** The squares where the ground is left out: a picture of them, its west and north side with its metres, and whether. */
interface Gone {
  goneAt: { value: THREE.DataTexture }
  goneBox: { value: THREE.Vector4 }
  goneOn: { value: number }
}

/** A kind of ground with its picture, and wide faint patches over it so that the repeat does not show. */
function groundMaterial(kind: string, gone: Gone) {
  const picture = groundPicture(kind)
  if (!picture) return undefined
  const { width, height, data } = picture
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), width, height)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 8
  map.needsUpdate = true
  const material = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, gone)
    shader.vertexShader =
      'varying vec2 vPlace; varying vec3 vSpot, vFace;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPlace=position.xz; vSpot=position*${(1 / GROUND_PERIOD).toFixed(6)}; vFace=normal;`,
      )
    shader.fragmentShader =
      `varying vec2 vPlace; varying vec3 vSpot, vFace; uniform sampler2D goneAt; uniform vec4 goneBox; uniform float goneOn;
      float spot(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
      float drift(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(spot(i),spot(i+vec2(1,0)),f.x),mix(spot(i+vec2(0,1)),spot(i+1.),f.x),f.y); }\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        // A steep bank has the picture from the side, or it would be drawn out down the slope.
        `vec2 there=(vPlace-goneBox.xy)/goneBox.zw;
        if(goneOn>.5&&all(greaterThan(there,vec2(0.)))&&all(lessThan(there,vec2(1.)))&&texture2D(goneAt,there).r>.5) discard;
        vec4 side=texture2D(map,abs(vFace.x)>abs(vFace.z)?vSpot.zy:vSpot.xy);
        diffuseColor*=mix(side,texture2D(map,vMapUv),smoothstep(.6,.8,abs(normalize(vFace).y)));
        diffuseColor.rgb*=1.+.16*(drift(vMapUv*.9)-.5)+.14*(drift(vMapUv*.23+7.)-.5);`,
      )
  }
  material.customProgramCacheKey = () => 'walk-ground'
  return material
}

/** The paint of trees: their crowns are broken up into leaves a hand wide, with the gaps between them, near by. */
function leafy() {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 paint; attribute float leaf; varying vec3 vPaint; varying vec4 vLeaf;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPaint=paint; vLeaf=vec4((instanceMatrix*vec4(position,1.)).xyz,leaf);`,
      )
    shader.fragmentShader =
      `varying vec3 vPaint; varying vec4 vLeaf;
      float spot3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
      float drift3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 o=vec2(0,1);
        return mix(mix(mix(spot3(i),spot3(i+o.yxx),f.x),mix(spot3(i+o.xyx),spot3(i+o.yyx),f.x),f.y),
          mix(mix(spot3(i+o.xxy),spot3(i+o.yxy),f.x),mix(spot3(i+o.xyy),spot3(i+o.yyy),f.x),f.y),f.z); }\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `float across=length(fwidth(vLeaf.xyz));
        float near=vLeaf.w*(1.-smoothstep(.03,.12,across));
        // Closer still, leaves the size of a hand.
        float fine=drift3(vLeaf.xyz*13.);
        fine=mix(fine,.4*fine+.6*drift3(vLeaf.xyz*52.),1.-smoothstep(.006,.025,across));
        float leaves=mix(.5,fine,near);
        if(leaves<.43*near) discard;
        float tufts=mix(.5,drift3(vLeaf.xyz*2.6),vLeaf.w);
        diffuseColor.rgb*=pow(clamp(vPaint*(1.+1.1*(leaves-.5)+.55*(tufts-.5)),0.,1.),vec3(2.2));`,
      )
  }
  material.customProgramCacheKey = () => 'walk-leaves'
  return material
}

/** One tree a metre high and a metre across: a stem and tiers of drooping boughs, or a stem and rounds of leaves. */
function treeShape(broad: boolean) {
  const at: number[] = []
  const rgb: number[] = []
  const leaf: number[] = []
  const chance = (n: number) => {
    const s = Math.sin(n * 127.1) * 43758.5453
    return s - Math.floor(s)
  }
  const add = (corners: number[][], colour: number[], lights: number[]) =>
    corners.forEach((corner, k) => {
      leaf.push(colour === bark ? 0 : 1)
      at.push(...corner)
      rgb.push(...colour.map((v) => v * lights[k]))
    })
  const bark = broad ? [0.62, 0.6, 0.54] : [0.33, 0.25, 0.19]
  for (let k = 0; k < 6; k++) {
    const [a, b] = [k, k + 1].map((n) => (n * Math.PI) / 3)
    const [r, h] = [0.04, broad ? 0.6 : 0.9]
    const [p, q] = [a, b].map((t) => [r * Math.cos(t), 0, r * Math.sin(t)])
    add([p, q, [0, h, 0]], bark, [0.8, 0.8, 1])
  }
  if (broad) {
    const ball = new THREE.IcosahedronGeometry(1, 2).getAttribute('position').array
    for (let blob = 0; blob < 7; blob++) {
      const turn = blob * 2.4
      const out = blob ? 0.24 : 0
      const centre = [out * Math.cos(turn), 0.42 + 0.075 * blob, out * Math.sin(turn)]
      const wide = 0.33 - 0.02 * blob
      for (let i = 0; i < ball.length; i += 9) {
        const corners = [0, 3, 6].map((k) => {
          const p = [ball[i + k], ball[i + k + 1], ball[i + k + 2]]
          const rough =
            0.8 + 0.4 * chance(Math.round(p[0] * 50) + 57 * Math.round(p[1] * 50) + 113 * Math.round(p[2] * 50) + blob)
          return [centre[0] + p[0] * wide * rough, centre[1] + p[1] * 0.16 * rough, centre[2] + p[2] * wide * rough]
        })
        const own = 0.88 + 0.2 * chance(blob)
        add(
          corners,
          [0.36, 0.49, 0.21],
          corners.map((c) => own * (0.55 + 0.6 * c[1])),
        )
      }
    }
  } else {
    const tiers = 11
    for (let tier = 0; tier < tiers; tier++) {
      const up = tier / tiers
      const reach = 0.5 * (1 - up) ** 0.85 + 0.03
      const [low, high] = [0.1 + 0.86 * up, 0.1 + 0.86 * up + 0.17 * (1 - 0.5 * up)]
      const boughs = 13 - Math.floor(tier / 2)
      for (let k = 0; k < boughs; k++) {
        const turn = ((k + 0.5 * (tier % 2) + 0.35 * chance(tier * 31 + k)) * 2 * Math.PI) / boughs
        const wide = (1.25 * Math.PI) / boughs
        const long = reach * (0.75 + 0.4 * chance(tier * 17 + k * 5))
        const drop = low - 0.03 * chance(k + tier * 3)
        const own = 0.8 + 0.35 * chance(tier * 7 + k * 11)
        const side = (t: number) => [0.72 * long * Math.cos(t), drop + 0.035, 0.72 * long * Math.sin(t)]
        const tip = [long * Math.cos(turn), drop - 0.012, long * Math.sin(turn)]
        const colour = [0.2, 0.32, 0.21]
        add([[0, high, 0], side(turn - wide), tip], colour, [0.55 * own, own, 1.15 * own])
        add([[0, high, 0], tip, side(turn + wide)], colour, [0.55 * own, 1.15 * own, own])
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
  geometry.setAttribute('paint', new THREE.Float32BufferAttribute(rgb, 3))
  geometry.setAttribute('leaf', new THREE.Float32BufferAttribute(leaf, 1))
  // Lit as one round crown, so that no single bough goes black.
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      at.flatMap((_, i) => {
        if (i % 3) return []
        const n = new THREE.Vector3(at[i], 0.35 * (at[i + 1] - 0.25), at[i + 2]).normalize()
        return n.length() ? n.toArray() : [0, 1, 0]
      }),
      3,
    ),
  )
  return geometry
}

/** Metres: as far as `sight` tells, which is past the far side of the campus. */
const FARTHEST = 2600

/** Paints how far each point is from the eye, in three bytes. Nothing is painted where there is only sky. */
function farness(gone?: Gone) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    blending: THREE.NoBlending,
    uniforms: { ...gone },
    vertexShader: `varying vec3 at, spot;
      void main(){ spot=position; vec4 seen=modelViewMatrix*vec4(position,1.); at=seen.xyz; gl_Position=projectionMatrix*seen; }`,
    fragmentShader: `varying vec3 at, spot; ${gone ? 'uniform sampler2D goneAt; uniform vec4 goneBox; uniform float goneOn;' : ''}
      void main(){
        ${
          gone
            ? `vec2 there=(spot.xz-goneBox.xy)/goneBox.zw;
        if(goneOn>.5&&all(greaterThan(there,vec2(0.)))&&all(lessThan(there,vec2(1.)))&&texture2D(goneAt,there).r>.5) discard;`
            : ''
        }
        float far=clamp(length(at)/${FARTHEST.toFixed(1)},0.,.9999999)*255.;
        float a=floor(far), b=floor((far-a)*256.), c=floor(((far-a)*256.-b)*256.);
        gl_FragColor=vec4(vec3(a,b,c)/255.,1.); }`,
  })
}

/** Street lights that light what is round them at once. The others only glow. */
const LIT = 10

/**
 * A soft glow round each lamp's glass. It is drawn a little before the glass, which would hide it. That of a low lamp is
 * small and close to it: the roof and the walls that it is in have to hide it from outside.
 */
function glows(lamps: Float32Array, keep: Keep) {
  const geometry = keep(new THREE.BufferGeometry())
  const fields = new THREE.InterleavedBuffer(lamps, LAMP_FIELDS)
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(fields, 3, 0))
  geometry.setAttribute('up', new THREE.InterleavedBufferAttribute(fields, 1, 3))
  const share = { value: 0 }
  const high = { value: 1 }
  const material = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { share, high, tint: { value: new THREE.Color(...LAMP_COLOUR) } },
      vertexShader: `uniform float high; attribute float up; varying float core;
        void main(){ vec4 at=modelViewMatrix*vec4(position,1.); float far=length(at.xyz);
          float low=1.-step(${LOW_LAMP.toFixed(2)},up);
          at.xyz*=max(.2,1.-mix(.6,.1,low)/far); gl_Position=projectionMatrix*at;
          float size=projectionMatrix[1][1]*high*mix(2.6,.8,low)/max(far,.5); gl_PointSize=clamp(size,3.,400.);
          core=min(1.,size/3.); }`,
      fragmentShader: `uniform float share; uniform vec3 tint; varying float core;
        void main(){ float d=2.*length(gl_PointCoord-.5); if(d>1.) discard;
          float halo=pow(1.-d,3.)*.55+smoothstep(.24,.12,d);
          gl_FragColor=vec4(mix(tint,vec3(1.),smoothstep(.3,.1,d))*halo*share*core,1.);
          #include <colorspace_fragment>
        }`,
    }),
  )
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 2
  return { points, share, high }
}

/** A photo to hang in the model: where it was taken from, and its corners from the top left, clockwise. */
export interface HungPhoto {
  url: string
  eye: readonly [number, number, number]
  corners: readonly (readonly [number, number, number])[]
  /** Its lines stand out. */
  open?: boolean
}

export function createWalkStage(
  canvas: HTMLCanvasElement,
  { parts: solids, trees, lamps: street }: Pick<World, 'parts'> & Partial<Pick<World, 'trees' | 'lamps'>>,
) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new THREE.Scene()
  const lens = new THREE.PerspectiveCamera(65, 1, 0.08, 2600)
  const sun = new THREE.DirectionalLight()
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.05
  Object.assign(sun.shadow.camera, { left: -SHADED, right: SHADED, top: SHADED, bottom: -SHADED, near: 1, far: 500 })
  const sky = new THREE.HemisphereLight()
  // The lamps of a floor, which are on by day and by night.
  const lamps = new THREE.AmbientLight(0xfff4e4, 0)
  scene.add(sun, sun.target, sky, lamps)

  const kept: { dispose: () => void }[] = []
  const keep: Keep = (one) => (kept.push(one), one)
  const spheres = { value: new THREE.Color() }
  const horizon = { value: new THREE.Color() }
  // Drawn behind everything: the horizon's colour below, the sky's above.
  const dome = new THREE.Mesh(
    keep(new THREE.SphereGeometry(1, 24, 16)),
    keep(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: { high: spheres, low: horizon },
        vertexShader:
          'varying vec3 way; void main(){ way=position; gl_Position=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); }',
        fragmentShader: `uniform vec3 high,low; varying vec3 way;
          void main(){ gl_FragColor=vec4(mix(low,high,pow(max(normalize(way).y,0.),.55)),1.);
          #include <colorspace_fragment>
          }`,
      }),
    ),
  )
  dome.frustumCulled = false
  dome.renderOrder = -1
  scene.add(dome)
  scene.fog = new THREE.Fog(0xffffff, 200, 2400)

  const gone: Gone = {
    goneAt: { value: new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat) },
    goneBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    goneOn: { value: 0 },
  }
  /** What is outdoors stays; what is indoors changes with the floor. */
  // What a floor's building has standing on the ground goes up and down with the outdoors.
  const [outside, inside, yard] = [new THREE.Group(), new THREE.Group(), new THREE.Group()]
  scene.add(outside, inside, yard)
  /** Photos that hang before the cameras that took them. They hide nothing for `sight`. */
  const photos = new THREE.Group()
  scene.add(photos)
  let hung: { dispose: () => void }[] = []
  let hanging = 0
  const takeDown = () => {
    photos.clear()
    for (const one of hung) one.dispose()
    hung = []
    hanging++
  }
  /** What hides what is behind it, for `sight`. A tree does not: the drawn ones are not where each branch is. */
  const hides: { mesh: THREE.Mesh; group: THREE.Group; ground: boolean }[] = []
  /** The buildings as they are from outside: closed, so nothing for someone in them. */
  const shut: THREE.Mesh[] = []
  /** What is out for part of the year, and the month that is shown. */
  const seasonal: { mesh: THREE.Mesh; months: readonly [number, number] }[] = []
  let month: number | undefined
  /** The seats of a theatre and their tables, with the seat of each triangle that shows. */
  const seated: { mesh: THREE.Mesh; solid: Solid; ones: Uint16Array }[] = []
  /** The folding gates of the rooms, which are drawn from their measures: their corners move. */
  const folding: { mesh: THREE.Mesh; gates: readonly FoldingGate[]; part: GatePart }[] = []
  let gatesOpen = 0
  const addGates = ({ id, colours, clear }: Solid, gates: readonly FoldingGate[], group: THREE.Group, keep: Keep) => {
    const part = clear ? 'pane' : 'frame'
    const at = gateCorners(gates, part, gatesOpen)
    const geometry = keep(new THREE.BufferGeometry())
    geometry.setAttribute('position', new THREE.BufferAttribute(at.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(at.normals, 3))
    const paint = Uint8Array.from(at.positions, (_, i) => colours[i % 3])
    geometry.setAttribute('paint', new THREE.BufferAttribute(paint, 3, true))
    const material = keep(painted())
    if (clear) Object.assign(material, { transparent: true, opacity: 1 - clear, depthWrite: false })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = id
    mesh.matrixAutoUpdate = false
    // It is small, and its middle goes with it.
    mesh.frustumCulled = false
    mesh.castShadow = !clear
    mesh.receiveShadow = true
    if (!clear) hides.push({ mesh, group, ground: false })
    folding.push({ mesh, gates, part })
    group.add(mesh)
  }
  const add = (solid: Solid, group: THREE.Group, keep: Keep) => {
    if (solid.gates) return addGates(solid, solid.gates, group, keep)
    const { positions, normals, colours, surface, ground, clear } = solid
    const shared: Record<string, THREE.BufferAttribute> = {
      position: new THREE.BufferAttribute(positions, 3),
      normal: new THREE.BufferAttribute(normals, 3),
      paint: new THREE.BufferAttribute(colours, 3, true),
    }
    const pictured = ground && groundMaterial(ground, gone)
    if (pictured) {
      const uv = new Float32Array((2 * positions.length) / 3)
      for (let i = 0, k = 0; i < positions.length; i += 3) {
        uv[k++] = positions[i] / GROUND_PERIOD
        uv[k++] = positions[i + 2] / GROUND_PERIOD
      }
      shared.uv = new THREE.BufferAttribute(uv, 2)
      if (pictured.map) keep(pictured.map)
    } else if (surface) shared.surface = new THREE.BufferAttribute(surface.values, 3)
    const material = keep(pictured || painted(surface))
    if (clear) Object.assign(material, { transparent: true, opacity: 1 - clear, depthWrite: false })
    for (const index of tiles(solid)) {
      const geometry = keep(new THREE.BufferGeometry())
      for (const [name, attribute] of Object.entries(shared)) geometry.setAttribute(name, attribute)
      geometry.setIndex(new THREE.BufferAttribute(index, 1))
      geometry.boundingSphere = ball(positions, index)
      const mesh = new THREE.Mesh(geometry, material)
      // Glass hides nothing.
      if (!clear) hides.push({ mesh, group, ground: !!pictured })
      mesh.matrixAutoUpdate = false
      mesh.castShadow = !ground && !clear
      mesh.receiveShadow = true
      group.add(mesh)
      if (solid.months) {
        seasonal.push({ mesh, months: solid.months })
        mesh.visible = false
      }
      if (group === inside) mesh.name = solid.id
      if (solid.ones) seated.push({ mesh, solid, ones: solid.ones })
      if (group === outside && solid.id.startsWith('building-')) {
        mesh.name = solid.id
        shut.push(mesh)
      }
    }
  }
  for (const solid of solids) add(solid, outside, keep)
  if (trees) {
    const material = keep(leafy())
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    for (const broad of [false, true]) {
      const shape = keep(treeShape(broad))
      const cells = new Map<string, number[]>()
      for (let i = 0; i < trees.length / TREE_FIELDS; i++) {
        const at = i * TREE_FIELDS
        if ((drawnAs(trees, i).species === 'aspen' || drawnAs(trees, i).species === 'birch') !== broad) continue
        const key = [0, 2].map((k) => Math.floor(trees[at + k] / TILE)).join()
        cells.set(key, [...(cells.get(key) ?? []), at])
      }
      for (const list of cells.values()) {
        const many = keep(new THREE.InstancedMesh(shape, material, list.length))
        list.forEach((at, k) => {
          const [x, y, z, height, radius] = trees.subarray(at, at + 5)
          turn.setFromAxisAngle(up, x + z)
          many.setMatrixAt(
            k,
            matrix.compose(new THREE.Vector3(x, y - 0.1, z), turn, new THREE.Vector3(2 * radius, height, 2 * radius)),
          )
        })
        many.computeBoundingSphere()
        many.castShadow = many.receiveShadow = true
        outside.add(many)
      }
    }
  }

  // The street lights: a glow on each, and light from those round the viewer.
  const glow = street?.length ? glows(street, keep) : undefined
  const bulbs = Array.from({ length: glow ? LIT : 0 }, () => new THREE.PointLight(0xffffff, 0, LAMP_REACH, 1.6))
  let burning = 0
  if (glow) outside.add(glow.points, ...bulbs)
  const burn = () => {
    if (!glow) return
    glow.share.value = burning
    glow.points.visible = burning > 0
    // The lights cost time in every material, so by day and in a room there are none.
    for (const bulb of bulbs) bulb.visible = burning > 0 && !rooms
  }

  const toSun = new THREE.Vector3(0, 1, 0)
  let shadedAt: THREE.Vector3 | undefined
  let shadedFor = 0
  let rooms: { parts: readonly Solid[]; hides: string; drop: OutdoorsDrop; covered: Footprint } | undefined
  let far: { plain: THREE.Material; ground: THREE.Material; target: THREE.WebGLRenderTarget } | undefined
  let used: { dispose: () => void }[] = []
  let theatre: Theatre = 'seats'
  /** The seats whose table is not as all of them are. */
  const turnedTables = new Set<number>()
  const seat = () => {
    for (const mesh of inside.children) mesh.visible = seatShows(mesh.name, theatre)
    for (const one of seated) {
      // One table can be open while the others are not, so both parts are there with every seat.
      one.mesh.visible = seatShows('seats', theatre)
      const { indices, ones = one.ones } = tablesShown(one.solid, theatre, turnedTables)
      one.ones = ones
      if (indices !== one.solid.indices) one.mesh.geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    }
    shadedAt = undefined
  }
  /** Puts the outdoors at the height it has for a viewer on this floor, and tells that height. */
  const setDown = (eye: Looking['eye']) =>
    (outside.position.y = yard.position.y = rooms ? -dropAt(rooms.drop, eye[0], eye[2]) : 0)
  return {
    /** The floor that the viewer is on, or nothing for the outdoors. */
    show(next: typeof rooms) {
      if (next === rooms) return
      rooms = next
      inside.clear()
      seated.length = 0
      folding.length = 0
      yard.clear()
      hides.splice(0, hides.length, ...hides.filter(({ group }) => group === outside))
      for (const one of used) one.dispose()
      used = []
      for (const solid of next?.parts ?? [])
        add(solid, solid.id.startsWith('yard') ? yard : inside, (one) => (used.push(one), one))
      gone.goneOn.value = next ? 1 : 0
      lamps.intensity = next ? Math.PI * 0.4 : 0
      if (next) {
        const { corner, cell, across, down, cells } = next.covered
        const picture = new THREE.DataTexture(cells as Uint8Array<ArrayBuffer>, across, down, THREE.RedFormat)
        picture.unpackAlignment = 1
        picture.needsUpdate = true
        used.push(picture)
        gone.goneAt.value = picture
        gone.goneBox.value.set(...corner, across * cell, down * cell)
      }
      if (!next) outside.position.y = yard.position.y = 0
      for (const mesh of shut) mesh.visible = mesh.name !== next?.hides
      seat()
      burn()
      shadedAt = undefined
    },
    /** Puts out what is out in this month, 1 to 12, and nothing of that kind where the month is not known. */
    season(next?: number) {
      if (next === month) return
      month = next
      for (const { mesh, months } of seasonal) mesh.visible = inSeason(months, month)
      shadedAt = undefined
    },
    /** Whether the seats of a theatre are there, and how their tablets are. */
    theatre(next: Theatre) {
      if (next === theatre) return
      theatre = next
      turnedTables.clear()
      seat()
    },
    /** How far the folding gates of the rooms are open, from 0 to 1. */
    gates(open: number) {
      if (open === gatesOpen) return
      gatesOpen = open
      for (const { mesh, gates, part } of folding) {
        const at = gateCorners(gates, part, open)
        for (const [name, values] of [
          ['position', at.positions],
          ['normal', at.normals],
        ] as const) {
          const attribute = mesh.geometry.getAttribute(name) as THREE.BufferAttribute
          attribute.array.set(values)
          attribute.needsUpdate = true
        }
      }
      if (folding.length) shadedAt = undefined
    },
    /** Whether a folding gate is at a place on the picture, -1 to 1 across and up. */
    atGate(across: number, up: number) {
      if (!folding.length) return false
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(across, up), lens)
      const gates = folding.map(({ mesh }) => mesh)
      const solid = hides.flatMap(({ mesh, group }) => (group === inside && mesh.visible ? [mesh] : []))
      const [hit] = ray.intersectObjects([...new Set([...solid, ...gates])], false)
      return !!hit && gates.includes(hit.object as THREE.Mesh)
    },
    /** Whether someone is among the seats of a theatre. */
    bySeats: ([x, y, z]: Looking['eye']) =>
      seated.some(
        ({ mesh }) => mesh.visible && mesh.geometry.boundingSphere?.containsPoint(new THREE.Vector3(x, y, z)),
      ),
    /** Opens or puts away the table of the seat at a place on the picture, -1 to 1 across and up. */
    turnTable(across: number, up: number) {
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(across, up), lens)
      const solid = hides.flatMap(({ mesh, group }) => (group === inside && mesh.visible ? [mesh] : []))
      const [hit] = ray.intersectObjects(solid, false)
      const one = seated.find(({ mesh }) => mesh === hit?.object)?.ones[hit.faceIndex!]
      if (one === undefined || one === NO_SEAT) return false
      if (!turnedTables.delete(one)) turnedTables.add(one)
      seat()
      return true
    },
    /** `fov` is the lens, degrees from top to bottom, for a view that has one of its own. */
    size(width: number, height: number, ratio: number, fov?: number) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      lens.aspect = width / Math.max(1, height)
      // A tall narrow screen would see little to its sides.
      lens.fov = fov ?? (lens.aspect < 1 ? 78 : 62)
      lens.updateProjectionMatrix()
      if (glow) glow.high.value = (height * ratio) / 2
    },
    light({ azimuthDegrees, elevationDegrees, sunColour, skyColour, cloudCover, visibilityKm }: ResolvedLight) {
      const [azimuth, height] = [azimuthDegrees, Math.max(4, elevationDegrees)].map((d) => (d * Math.PI) / 180)
      toSun.set(Math.sin(azimuth) * Math.cos(height), Math.sin(height), -Math.cos(azimuth) * Math.cos(height))
      const up = elevationDegrees > -1
      sun.color.setRGB(...sunColour)
      sun.intensity = up ? Math.PI * 0.8 * (1 - 0.85 * cloudCover) : 0
      sun.castShadow = up && cloudCover < 0.9
      const day = Math.min(1, Math.max(0.12, (elevationDegrees + 8) / 16))
      sky.color.setRGB(...skyColour)
      sky.groundColor.setRGB(0.55, 0.52, 0.47)
      sky.intensity = Math.PI * (0.5 + 0.35 * cloudCover) * day
      const [r, g, b] = skyColour
      const grey = (r + g + b) / 3
      const mix = (v: number, blue: number) => (cloudCover * grey * 0.8 + (1 - cloudCover) * blue * v) * day
      spheres.value.setRGB(mix(r, 0.2), mix(g, 0.42), mix(b, 0.85))
      horizon.value.setRGB(mix(r, 0.66), mix(g, 0.78), mix(b, 0.92))
      const fog = scene.fog as THREE.Fog
      fog.color.copy(horizon.value)
      fog.far = Math.max(150, Math.min(6000, visibilityKm * 600))
      fog.near = fog.far * 0.12
      burning = lampsBurn(elevationDegrees)
      burn()
      shadedAt = undefined
    },
    /**
     * Hangs photos in the model, each with the lines from its camera, in place of those there were. `ready` is told as
     * each picture comes, to draw again.
     */
    hang(pictures: readonly HungPhoto[], ready: () => void) {
      takeDown()
      const now = hanging
      const own: Keep = (one) => (hung.push(one), one)
      for (const { url, eye, corners, open } of pictures) {
        const plane = own(new THREE.BufferGeometry())
        plane.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3))
        plane.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2))
        plane.setIndex([0, 3, 2, 0, 2, 1])
        const material = own(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false }))
        const mesh = new THREE.Mesh(plane, material)
        // White until its picture is here would be a flash.
        mesh.visible = false
        new THREE.TextureLoader().load(url, (texture) => {
          if (now !== hanging) return texture.dispose()
          own(texture)
          texture.colorSpace = THREE.SRGBColorSpace
          material.map = texture
          material.needsUpdate = true
          mesh.visible = true
          ready()
        })
        const lines = own(new THREE.BufferGeometry())
        const edge = corners.flatMap((corner, i) => [eye, corner, corner, corners[(i + 1) % 4]])
        lines.setAttribute('position', new THREE.Float32BufferAttribute(edge.flat(), 3))
        const ink = own(new THREE.LineBasicMaterial({ color: open ? 0xf47230 : 0xffffff, fog: false }))
        photos.add(mesh, new THREE.LineSegments(lines, ink))
      }
    },
    draw({ eye, bearing, pitch }: Looking) {
      if (rooms) {
        const height = setDown(eye)
        // Its shadows go along, by steps that are not seen.
        if (Math.abs(height - shadedFor) > 0.04) {
          shadedAt = undefined
          shadedFor = height
        }
      }
      lens.position.set(...eye)
      const [turn, tilt] = [bearing, pitch].map((d) => (d * Math.PI) / 180)
      lens.lookAt(
        eye[0] + Math.sin(turn) * Math.cos(tilt),
        eye[1] + Math.sin(tilt),
        eye[2] - Math.cos(turn) * Math.cos(tilt),
      )
      // The shadows go before the viewer, where they look.
      const middle = new THREE.Vector3(
        eye[0] + Math.sin(turn) * SHADED * 0.6,
        eye[1],
        eye[2] - Math.cos(turn) * SHADED * 0.6,
      )
      if (!shadedAt || shadedAt.distanceTo(middle) > AGAIN) {
        shadedAt = middle
        // By whole points of the shadow's picture, or its edges would crawl.
        const step = (2 * SHADED) / 2048
        sun.target.position.copy(middle).divideScalar(step).round().multiplyScalar(step)
        sun.position.copy(toSun).multiplyScalar(250).add(sun.target.position)
        sun.target.updateMatrixWorld()
        renderer.shadowMap.needsUpdate = true
      }
      if (street && bulbs[0]?.visible) {
        const beside = lampsBeside(street, eye, bearing, LIT)
        bulbs.forEach((bulb, i) => {
          const lamp = beside[i]
          bulb.intensity = 0
          if (!lamp) return
          bulb.position.fromArray(street, lamp.at)
          bulb.color.setRGB(...LAMP_COLOUR)
          bulb.intensity = burning * lamp.share * lampStrength(street[lamp.at + 3])
        })
      }
      renderer.render(scene, lens)
    },
    /**
     * How far each pixel of a picture sees: metres straight from the eye, NaN for the sky, row by row from the top.
     * The picture on the canvas stays as it is. `fov` is from top to bottom, and `roll` raises the right side. The lens
     * can look off the middle (`LensShift`).
     */
    sight(
      { eye, bearing, pitch, roll, shiftX = 0, shiftY = 0 }: Looking & { roll: number } & LensShift,
      width: number,
      height: number,
      fov: number,
    ) {
      far ??= { plain: farness(), ground: farness(gone), target: new THREE.WebGLRenderTarget(1, 1) }
      far.target.setSize(width, height)
      setDown(eye)
      const eyes = new THREE.PerspectiveCamera(fov, width / height, 0.08, FARTHEST)
      if (shiftX || shiftY) eyes.setViewOffset(width, height, -shiftX * width, -shiftY * width, width, height)
      const [turn, tilt] = [bearing, pitch].map((d) => (d * Math.PI) / 180)
      eyes.position.set(...eye)
      eyes.lookAt(
        eye[0] + Math.sin(turn) * Math.cos(tilt),
        eye[1] + Math.sin(tilt),
        eye[2] - Math.cos(turn) * Math.cos(tilt),
      )
      eyes.rotateZ((roll * Math.PI) / 180)
      const own = hides.map(({ mesh, ground }) => {
        const { material } = mesh
        mesh.material = ground ? far!.ground : far!.plain
        return material
      })
      const only = new Set<THREE.Object3D>(hides.map(({ mesh }) => mesh))
      const groups: THREE.Object3D[] = [outside, inside, yard]
      const put = [scene, ...groups].flatMap(({ children }) =>
        children.filter((one) => one.visible && !groups.includes(one) && !only.has(one)),
      )
      const { fog } = scene
      for (const one of put) one.visible = false
      scene.fog = null
      const clear = renderer.getClearAlpha()
      const shadows = renderer.shadowMap.needsUpdate
      renderer.shadowMap.needsUpdate = false
      const bytes = new Uint8Array(4 * width * height)
      try {
        renderer.setRenderTarget(far.target)
        renderer.setClearAlpha(0)
        renderer.clear()
        renderer.render(scene, eyes)
        renderer.readRenderTargetPixels(far.target, 0, 0, width, height, bytes)
      } finally {
        renderer.setRenderTarget(null)
        renderer.setClearAlpha(clear)
        renderer.shadowMap.needsUpdate = shadows
        scene.fog = fog
        for (const one of put) one.visible = true
        hides.forEach(({ mesh }, i) => (mesh.material = own[i]))
      }
      const distance = new Float32Array(width * height)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const at = 4 * ((height - 1 - y) * width + x)
          distance[y * width + x] = bytes[at + 3]
            ? ((bytes[at] + (bytes[at + 1] + bytes[at + 2] / 256) / 256) / 255) * FARTHEST
            : NaN
        }
      return distance
    },
    dispose() {
      takeDown()
      if (far) for (const one of [far.plain, far.ground, far.target]) one.dispose()
      for (const one of [...kept, ...used]) one.dispose()
      sun.shadow.dispose()
      renderer.dispose()
    },
  }
}
export type WalkStage = ReturnType<typeof createWalkStage>
