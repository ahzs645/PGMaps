import * as T from 'three'
import { earthCurvatureDropMeters } from '@/lib/photoMatching/curvature'
import { haversineKm } from '@/lib/geo'
import { center, grade, roughness } from '../../core/trail'
import { clamp, legs, locate, pausesOn, station, type Location } from '../../core/route'
import type { Elevations } from '../../relief'
import type { Stage } from '../land'
import { Shapes, tau } from '../shapes'
import { field } from './field'

// Applied after the colour-space conversion in both local renderers. The
// valleys fill with haze before the peaks. In rain and whiteout the horizon
// loses its blue tint and falls into the same mist as the nearby road.
export const rangeFragment = `
  vec3 rangeColour(vec3 c,vec3 p,vec3 air,float density){
    vec3 v=p-cameraPosition;
    float d=length(v);
    float elevation=max(0.,v.y/d);
    // The same gravel grain on sloping ground, blended between the three
    // principal planes. A single top-down map streaks down a steep face.
    vec3 n=cross(dFdx(p),dFdy(p));
    vec3 w=n*n;
    w/=max(1.e-10,w.x+w.y+w.z);
    vec3 broad=p*.0023;
    vec4 crags=w.y*texture2D(mineral,broad.xz)+w.x*texture2D(mineral,broad.yz)+w.z*texture2D(mineral,broad.xy);
    vec3 uv=p*.005 + (crags.r-.5)*.06;
    vec4 grit=w.y*texture2D(mineral,uv.xz)+w.x*texture2D(mineral,uv.yz)+w.z*texture2D(mineral,uv.xy);
    vec4 stone=texture2D(mineral,uv.xz*2.78+uv.y*vec2(.62,-.49));
    float vein=.39*sin(.6*p.y+.09*p.x+.16*p.z+5.*(crags.r+grit.r))+.6*grit.r;
    float detail=.25*(crags.r-.5)+.46*(grit.r-.5)+1.05*(grit.g-.48)+.44*(stone.r-.5)+.13*(vein-.3);
    c*=1.+detail;
    // Scrub on the lower slopes, thinning out on the steep faces.
    float speck=1.-smoothstep(.29,.49,grit.g);
    c*=mix(vec3(1.),vec3(.6,.63,.56),speck*(.3+.4*smoothstep(.1,.6,w.y)));
    float storm=smoothstep(.0015,.0035,density);
    float evening=smoothstep(.001,.00135,density);
    vec3 tint=mix(vec3(.67,.735,.84),air,evening*.5);
    tint=mix(tint,air,storm);
    tint*=1.-min(.33,elevation*1.12);
    float depth=d*density*mix(.81,1.,storm)*max(.72,1.09-elevation*1.8);
    return mix(c,tint,1.-exp(-depth*depth));
  }
`

function material(mineral: T.DataTexture) {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.mineral = { value: mineral }
    shader.vertexShader =
      'varying vec3 world;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nworld=(modelMatrix*vec4(position,1.)).xyz;',
      )
    shader.fragmentShader =
      'varying vec3 world; uniform sampler2D mineral;\n' +
      rangeFragment +
      shader.fragmentShader.replace(
        '#include <fog_fragment>',
        '#ifdef FOG_EXP2\ngl_FragColor.rgb=rangeColour(gl_FragColor.rgb,world,fogColor,fogDensity);\n#endif',
      )
  }
  return mat
}

/** A place on the drive whose real horizon stands behind the road. */
export type Lookout = { index: number; fraction: number; s: number; lng: number; lat: number; mesh: number }

/** Every stop has its own horizon, and so does the start of the stage, a shot
 * filmed between two stops, and the middle of a very long leg. Stops at
 * the same spot share one. */
export function lookouts(stage: Stage) {
  const found: Lookout[] = []
  let meshes = 0
  const add = (index: number, fraction: number) => {
    const { s, lng, lat } = locate(index, fraction)
    const same = found.find((p) => Math.abs(p.s - s) < 3 && haversineKm(p.lat, p.lng, lat, lng) < 0.1)
    found.push({ index, fraction, s, lng, lat, mesh: same ? same.mesh : meshes++ })
  }
  for (let i = stage.first; i <= stage.last; i++) {
    // A truck transfer or a cut in the film has no drive to look out from.
    const drive = station[i] > (i > stage.first ? station[i - 1] : 0) && !legs[i].transfer
    if (drive) {
      if (i === stage.first) add(i, 0)
      const between = pausesOn(i)
      if (!between.length && legs[i].length > 50000) between.push(0.5)
      for (const f of between) add(i, f)
    }
    add(i, 1)
  }
  return found
}

/** The horizon at this point of the drive, and the next one with its share
 * while one hands over to the other. */
export function horizonAt(places: Lookout[], { index, fraction }: Pick<Location, 'index' | 'fraction'>) {
  const next = places.findIndex((p) => p.index === index && p.fraction >= fraction - 1e-6)
  const to = places[Math.max(0, next)]
  const from = places[Math.max(0, next - 1)]
  const start = from.index === index ? from.fraction : 0
  const length = to.s - from.s
  if (from.mesh === to.mesh || length <= 0 || to.fraction <= start) return { from: to.mesh, to: to.mesh, share: 1 }
  const along = (fraction - start) / (to.fraction - start)
  const width = Math.min(0.6, 50 / length)
  return { from: from.mesh, to: to.mesh, share: clamp((along - 0.5) / width + 0.5) }
}

const around = 600
const rings = 32
const eye = 1.6
const nearest = 250
const farthest = 75000
const outer = 2485
// The grid smooths over the gullies that catch the light on a real face.
const steepen = 1.9

/** Ranges as they stand round one lookout. The drive squeezes many kilometres
 * into a few hundred metres, so a mountain keeps its bearing and its height
 * above the eye, and only its distance is squeezed. Each ring takes the
 * highest ground in its band of real distance. The skyline is then the one
 * that the camera matching finds in the film at the same spot. */
function horizon(stage: Stage, place: Lookout, relief: Elevations | null, height: (x: number, s: number) => number) {
  const { land, size } = stage
  const { s, lng, lat } = place
  const base = grade(land, s) + eye
  const middle = center(land, s)
  const altitude = (relief?.at(lng, lat) ?? 1500) + eye
  const metresLng = 111320 * Math.cos((lat * Math.PI) / 180)
  const alpine = land === 'creek' || land === 'summit' || land === 'pass'
  const snowfield = land === 'summit'
  const snowy = snowfield || land === 'creek'
  const dark = new T.Color(snowfield ? 0x3d4048 : alpine ? 0x4a4641 : land === 'river' ? 0x47413d : 0x5c5452)
  const light = new T.Color(
    snowfield ? 0x7d7870 : alpine ? 0xac9d8c : land === 'river' ? 0x8f8374 : land === 'vegas' ? 0xb9ab9b : 0xb09c8b,
  )
  const haze = new T.Color(0x707d95)
  const snow = new T.Color(0xe3e5e7)
  const trees = new T.Color(0x434a39)
  const tint = new T.Color()
  const shift = stage.chapter * 13.2
  const samples = 6
  const step = Math.pow(farthest / nearest, 1 / (rings * samples))
  const turnSin = Math.sin((stage.bearing * Math.PI) / 180),
    turnCos = Math.cos((stage.bearing * Math.PI) / 180)
  const g = new Shapes()
  // Start each ring beyond the ends and shoulders of the drive.
  const inner = Array.from({ length: around }, (_, i) => {
    const a = (tau * i) / around
    const side = Math.abs(Math.sin(a)) / 215
    const along = Math.cos(a) / (Math.cos(a) > 0 ? size - s + 190 : s + 190)
    return 1 / Math.hypot(side, along)
  })
  const below = new Float32Array(around)
  for (let j = 0; j < rings; j++) {
    const away = j / (rings - 1)
    for (let i = 0; i < around; i++) {
      const a = (tau * i) / around
      const dx = Math.sin(a),
        dz = -Math.cos(a)
      const heading = ((stage.bearing * Math.PI) / 180 + a) % tau
      const east = Math.sin(heading) / metresLng,
        north = Math.cos(heading) / 110574
      let slope = -Infinity,
        top = altitude,
        distance = nearest
      for (let k = 0; k < samples && relief; k++) {
        const d = nearest * step ** (j * samples + k)
        const h = relief.at(lng + east * d, lat + north * d)
        const rise = (h - altitude - earthCurvatureDropMeters(d)) / d
        if (rise > slope) {
          slope = rise
          top = h
          distance = d
        }
      }
      const radius = inner[i] * (outer / inner[i]) ** away
      const x = middle + radius * dx
      const z = radius * dz - s
      const ridge = field(shift + dx * 15 - radius * 0.005, dz * 15 + radius * 0.004)
      // Without the elevation grid, low hills stand in for the ranges.
      if (!relief) slope = (0.05 + 0.03 * field(shift + dx * 4, dz * 4) + 0.02 * ridge) * roughness(land) * away
      // Tuck the first rows under the banks so that no edge shows.
      const shown = clamp(j / 2)
      const buried = Math.min(height(x, -z), base) - 6
      const y = shown < 1 ? buried + Math.max(0, base + slope * radius - buried) * shown : base + slope * radius
      // One row of the mesh can span a whole cliff. Noise that differs from
      // column to column would stripe it from foot to top, so leave that
      // face to the shader's grain.
      const calm = 1 / (1 + (Math.max(0, y - below[i]) / 22) ** 2)
      below[i] = y
      const fold = calm * ridge
      const gully = 0.32 + calm * (Math.abs(field(dx * 24 + radius * 0.011, dz * 24 + radius * 0.013 + shift)) - 0.32)
      const ledge = calm * field(dx * 48 - radius * 0.019, dz * 48 + radius * 0.034)
      const strata = Math.sin(y * 0.27 + z * 0.018 - x * 0.04 + ledge * 0.74)
      tint.copy(dark).lerp(light, clamp(0.5 + 0.28 * fold - 0.34 * gully + 0.17 * strata + 0.24 * ledge))
      tint.lerp(haze, clamp(0.06 + 0.6 * (1 - Math.exp(-distance / 28000))))
      let gx = 0,
        gy = 0,
        woods = 0
      if (relief) {
        const span = Math.max(130, distance * 0.012)
        const px = lng + east * distance,
          py = lat + north * distance
        gx = (relief.at(px + span / metresLng, py) - relief.at(px - span / metresLng, py)) / (2 * span)
        gy = (relief.at(px, py + span / 110574) - relief.at(px, py - span / 110574)) / (2 * span)
        // Pinyon and juniper on the high slopes, thinning out on the cliffs.
        woods = clamp((top - 1650) / 350) * clamp(1.25 - 1.1 * Math.hypot(gx, gy))
        tint.lerp(trees, woods * clamp(0.62 + 0.6 * fold + 0.4 * ledge) * clamp(1.1 - distance / 60000))
      }
      if (snowy) {
        const drift = calm * field(x * 0.064, z * 0.058)
        const snowline = snowfield ? 2070 : 2330
        // The road climbs through brown hills before it reaches the snow.
        const lying = snowfield ? clamp((s - 170) / 90) : 1
        // Snow lies between the trees, not on them.
        tint.lerp(
          snow,
          lying * (1 - 0.55 * woods) * clamp((top - snowline) / 744 + drift * 0.44 + ledge * 0.19 - gully * 0.5),
        )
      }
      g.point(x, y - base, z, tint)
      // Light the real slope. The squeezed one would turn every range into
      // a wall facing the road.
      if (relief) {
        const nx = -gx * steepen,
          ny = -gy * steepen
        const n = 1 / Math.hypot(nx, ny, 1)
        g.n.push((nx * turnCos - ny * turnSin) * n, n, -(nx * turnSin + ny * turnCos) * n)
      }
      if (j > 0) {
        const k = j * around + i,
          next = j * around + ((i + 1) % around)
        g.quad(k - around, next - around, next, k)
      }
    }
  }
  // Shade recessed folds on the shared mesh. The renderer still lights
  // the exposed faces from the actual position of the sun.
  for (let j = 1; j < rings - 1; j++)
    for (let i = 0; i < around; i++) {
      const k = (j * around + i) * 3
      const left = k + (i === 0 ? around - 1 : -1) * 3
      const right = k + (i === around - 1 ? 1 - around : 1) * 3
      const drop = g.p[left + 1] + g.p[right + 1] - 2 * g.p[k + 1]
      const scale = Math.hypot(g.p[right] - g.p[left], g.p[right + 2] - g.p[left + 2])
      const shadow = 1 - clamp((drop / scale) * 0.65, 0, 0.29)
      for (let c = 0; c < 3; c++) g.c[k + c] *= shadow
    }
  return { shape: g, base }
}

/** The real skyline of each lookout in the stage. `show` keeps the one for
 * the current spot and raises the next as the last sinks between two stops. */
export function mountains(
  root: T.Group,
  stage: Stage,
  relief: Elevations | null,
  mineral: T.DataTexture,
  height: (x: number, s: number) => number,
) {
  const places = lookouts(stage)
  const group = new T.Group()
  group.name = 'Mountain skylines'
  root.add(group)
  const paint = material(mineral)
  const ranges: T.Mesh[] = []
  for (const place of places) {
    if (ranges[place.mesh]) continue
    const { shape, base } = horizon(stage, place, relief, height)
    const hills = shape.mesh('Mountain skyline', group, paint)
    hills.position.y = base
    hills.userData.ranges = true
    hills.castShadow = false
    hills.renderOrder = -4
    hills.receiveShadow = false
    ranges[place.mesh] = hills
  }
  const show = (loc: Pick<Location, 'index' | 'fraction'>) => {
    const { from, to, share } = horizonAt(places, loc)
    ranges.forEach((hills, i) => {
      const rise = i === to ? Math.min(1, share * 2) : i === from ? Math.min(1, 2 - share * 2) : 0
      hills.visible = rise > 0
      hills.scale.y = Math.max(0.001, rise)
    })
  }
  show({ index: stage.first, fraction: 1 })
  group.userData.show = show
  return show
}
