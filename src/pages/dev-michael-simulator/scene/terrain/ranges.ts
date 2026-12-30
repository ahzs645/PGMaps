import * as T from 'three'
import { frameMatrix } from '@/lib/engines/liveScene'
import { localFrame } from '@/lib/routeTools/geometry'
import { grade, roughness } from '../../core/trail'
import { clamp, mix, stageFrame } from '../../core/route'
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
    vec4 crags=texture2D(mineral,p.xz*.0023);
    vec3 uv=p*.005 + (crags.r-.5)*.06;
    vec4 grit=w.y*texture2D(mineral,uv.xz)+w.x*texture2D(mineral,uv.yz)+w.z*texture2D(mineral,uv.xy);
    vec4 stone=texture2D(mineral,uv.xz*2.78+uv.y*vec2(.62,-.49));
    float vein=.39*sin(.6*p.y+.09*p.x+.16*p.z+5.*(crags.r+grit.r))+.6*grit.r;
    float detail=.25*(crags.r-.5)+.46*(grit.r-.5)+1.05*(grit.g-.48)+.44*(stone.r-.5)+.13*(vein-.3);
    c*=1.+detail;
    // Scrub on the lower slopes, thinning out on the steep faces.
    float speck=1.-smoothstep(.29,.49,texture2D(mineral,p.xz*.0061).g);
    c*=mix(vec3(1.),vec3(.6,.63,.56),speck*.7*smoothstep(.3,.8,w.y));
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
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nworld=position;')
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

/** Concentric rings sample USGS relief with the chapter's bearing. Preserve
 * the 12:1 horizontal and 8.9:1 vertical scale. Low foothills bridge the
 * playable valley to the wider grid. Fine erosion is illustrative. */
export function mountains(
  root: T.Group,
  stage: Stage,
  relief: Elevations | null,
  mineral: T.DataTexture,
  height: (x: number, s: number) => number,
) {
  const { mid, size, land } = stage
  const origin = localFrame([mid.lng, mid.lat])
  const matrix = frameMatrix(stageFrame(stage))
  const surveyed = (x: number, s: number) => {
    const east = matrix[0] * x - matrix[8] * s + matrix[12]
    const north = matrix[1] * x - matrix[9] * s + matrix[13]
    const [lng, lat] = origin.toLngLat(east * 12, north * 12)
    return relief?.at(lng, lat) ?? 1500
  }
  const base = surveyed(0, size / 2)
  const n = 504,
    rings = 42
  const g = new Shapes()
  const alpine = land === 'creek' || land === 'summit' || land === 'pass'
  const snowfield = land === 'summit'
  const dark = new T.Color(snowfield ? 0x3d4048 : alpine ? 0x4a4641 : land === 'river' ? 0x47413d : 0x5c5452)
  const light = new T.Color(
    snowfield ? 0x7d7870 : alpine ? 0xac9d8c : land === 'river' ? 0x8f8374 : land === 'vegas' ? 0xb9ab9b : 0xb09c8b,
  )
  const haze = new T.Color(0x707d95)
  const snow = new T.Color(0xe3e5e7)
  const tint = new T.Color()
  const strength = land === 'salt' ? 0.37 : land === 'vegas' ? 0.66 : 0.73 + 0.59 * roughness(land)
  const shift = stage.chapter * 13.2
  for (let j = 0; j < rings; j++) {
    const distance = j / (rings - 1)
    const radius = 155 + Math.pow(distance, 1.49) * 2330
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n
      const dx = Math.sin(a),
        dz = -Math.cos(a)
      const x = radius * dx
      const z = -size / 2 + (radius + size * 0.5) * dz
      // Rings are elongated along the drive. Sample their actual positions
      // and follow the nearer end of the stage into the surrounding relief.
      // At Pine Nut this keeps the crest behind the downhill campsite.
      const s = clamp(-z, 0, size)
      const h = surveyed(x, -z)
      const level = mix(surveyed(0, s), base, clamp((radius - 315) / 1440))
      const source = Math.max(-14, (h - level) / 8.9)
      const spur = field(shift + dx * 4 + radius * 0.002, dz * 4 - radius * 0.003)
      const fold = field(shift + dx * 15 - radius * 0.005, dz * 15 + radius * 0.004)
      const gully = Math.abs(field(dx * 24 + radius * 0.011, dz * 24 + radius * 0.013 + shift))
      const ledge = field(dx * 48 - radius * 0.019, dz * 48 + radius * 0.034)
      const depth = radius * (1 + 0.14 * spur)
      const foothills = 18 * clamp(1 - Math.abs(depth - 346) / 167)
      const middle = 54 * clamp(1 - Math.abs(depth - 714) / 350)
      const distant = 93 * clamp(1 - Math.abs(depth - 1380) / 770)
      const shape = 0.91 + 0.47 * spur + 0.27 * fold - 0.13 * gully + 0.077 * ledge
      const local = (foothills + middle + distant) * shape * strength * (0.88 + 0.26 * Math.abs(dx))
      // Let measured peaks replace the illustrative hills as relief rises.
      // Blend the inner skirt into the banks over several rings so a falling
      // road never exposes a near-vertical first row.
      const rise = clamp((radius - 155) / 184)
      const ridge = source + local * (1 - 0.85 * clamp(source / (local + 12)))
      const anchor = grade(land, s)
      const skirt = rise < 1 ? Math.min(height(x, -z) - anchor - 6, -6) : 0
      const y = anchor + ridge * rise + skirt * (1 - rise) ** 2
      const strata = Math.sin(y * 0.27 + z * 0.018 - x * 0.04 + ledge * 0.74)
      tint.copy(dark).lerp(light, clamp(0.5 + 0.28 * fold - 0.34 * gully + 0.17 * strata + 0.24 * ledge))
      tint.lerp(haze, clamp(0.19 + 0.61 * distance))
      if (alpine) {
        const drift = field(x * 0.064, z * 0.058)
        const snowline = snowfield ? 2070 : 2330
        // The road climbs through brown hills before it reaches the snow.
        const lying = snowfield ? clamp((s - 170) / 90) : 1
        tint.lerp(snow, lying * clamp((h - snowline) / 744 + drift * 0.44 + ledge * 0.19 - gully * 0.5))
      }
      g.point(x, y, z, tint)
      if (j > 0) {
        const k = j * n + i,
          next = j * n + ((i + 1) % n)
        g.quad(k - n, next - n, next, k)
      }
    }
  }
  // Shade recessed folds on the shared mesh. The renderer still lights
  // the exposed faces from the actual position of the sun.
  for (let j = 1; j < rings - 1; j++)
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3
      const left = k + (i === 0 ? n - 1 : -1) * 3
      const right = k + (i === n - 1 ? 1 - n : 1) * 3
      const drop = g.p[left + 1] + g.p[right + 1] - 2 * g.p[k + 1]
      const scale = Math.hypot(g.p[right] - g.p[left], g.p[right + 2] - g.p[left + 2])
      const shadow = 1 - clamp((drop / scale) * 0.65, 0, 0.29)
      for (let c = 0; c < 3; c++) g.c[k + c] *= shadow
    }
  const hills = g.mesh('Mountain skyline', root, material(mineral))
  hills.userData.ranges = true
  hills.castShadow = false
  hills.renderOrder = -4
  hills.receiveShadow = false
}
