import * as T from 'three'
import { resolveLight, type Conditions } from '@/lib/engines/conditions'
import { seededRandom } from '@/lib/seededRandom'
import type { Sky } from '../core/trip'
import type { Location } from '../core/route'

// The film doesn't publish capture dates. Use an autumn daylight cycle in
// Nevada to place the sun and moon, shared by both pictures of the drive.
const sunTimes: Record<Sky, string> = {
  morning: '08:20',
  sun: '14:35',
  warm: '15:36',
  dusk: '17:50',
  night: '21:30',
  rain: '13:15',
  snow: '16:45',
  snowDusk: '17:55',
  frost: '08:15',
  rainbow: '16:18',
}
const date = '2025-10-25'
export const snowing = (sky: Sky | undefined) => sky === 'snow' || sky === 'snowDusk'
export function stageLight(sky: Sky, stage: Location['stage']) {
  const conditions: Conditions = {
    sun: { kind: 'clock', date, time: sunTimes[sky], timeZone: 'America/Los_Angeles' },
    weather: sky === 'rain' ? 'rain' : snowing(sky) ? 'snow' : 'clear',
    cloudCover: sky === 'rainbow' ? 0.8 : sky === 'night' ? 0.05 : 0.14,
    visibilityKm: snowing(sky) ? 1.2 : sky === 'rain' ? 3.5 : 18,
    ground: snowing(sky) || sky === 'frost' || (stage.land === 'summit' && sky === 'night') ? 'snow' : 'bare',
  }
  return resolveLight(conditions, {
    place: stage.mid,
    today: new Date(date + 'T18:00:00Z'),
    page: {
      azimuthDegrees: 220,
      elevationDegrees: 20,
      sunColour: [1, 0.8, 0.68],
      skyColour: [0.45, 0.54, 0.7],
    },
  })
}

/** Sky in world space. A sun disk, streaky high cloud, stars and a second
 * bow after the storm. Atmospheric scattering fades the mountains into it. */
const skyVertex = `
varying vec3 ray;
void main() {
  ray = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  gl_Position.z = gl_Position.w;
}`
const skyFragment = `
varying vec3 ray;
uniform vec3 zenith;
uniform vec3 rim;
uniform vec3 sun;
uniform vec3 glow;
uniform float clouds;
uniform float bright;
uniform float bow;
uniform float city;
uniform float t;
float hash(vec2 v) {
  vec3 p=fract(vec3(v.xyx)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float fbm(vec2 p) {
  float a=.5;
  float v=0.;
  for(int i=0;i<5;i++){
    v+=noise(p)*a;
    p=mat2(1.88,.82,-.82,1.88)*p+2.417;
    a*=.5;
  }
  return v;
}
vec3 rainbow(float d){
  vec3 bands=vec3(smoothstep(.31,.8,d),sin(d*3.14159),1.-smoothstep(.21,.63,d));
  return bands*smoothstep(.01,.3,d)*(1.-smoothstep(.76,1.,d));
}
void main(){
  vec3 dir=normalize(ray);
  float h=max(dir.y,0.);
  float l=max(dot(dir,sun),0.);
  vec3 col=mix(rim,zenith,1.-exp(-5.65*h));
  vec2 uv=dir.xz/(h+.058);
  float small=fbm(uv*vec2(.72,1.55)+vec2(t*.0023,10.9));
  float mist=smoothstep(.61-clouds*.25,.825-clouds*.215,small);
  float trace=smoothstep(.56,.88,fbm(uv*vec2(.22,1.7)+vec2(t*.005,3.21)));
  float cloud=(mist*.82+trace*.27)*smoothstep(.036,.24,h);
  vec3 lining=mix(rim*.84,vec3(1.05,.968,.852)*bright,clamp(.72+small*.48-clouds*.62,0.,1.));
  col=mix(col,lining,cloud);
  col+=glow*(.19*pow(l,8.)+.365*pow(l,62.)+.62*pow(l,506.)+2.8*smoothstep(.99975,.99987,l))*(1.-cloud*.6);
  if(bright<.08){
    float az=dot(normalize(dir.xz),normalize(vec2(.14,-1.)));
    col+=city*vec3(.84,.49,.18)*pow(max(0.,az),8.)*.51*exp(-6.6*abs(h-.047));
    vec2 star=dir.xz*510./max(.33,h+.15);
    float pick=hash(floor(star));
    col+=smoothstep(.9965,.9998,pick)*(.52-length(fract(star)-.5))*smoothstep(.04,.28,h);
  }
  if(bow>0.){
    // One low, complete arc with a faint second bow outside it.
    float d=length(vec2(dir.x-.05,dir.y+.27));
    float ahead=smoothstep(0.,.2,-dir.z)*smoothstep(-.004,.02,dir.y);
    col+=vec3(1.2,.82,.86)*(.4*rainbow((d-.428)/.032)+.12*rainbow((.566-d)/.044))*ahead;
  }
  gl_FragColor=vec4(max(col,vec3(0)),1.);
  #include <colorspace_fragment>
}`

export function weather(scene: T.Scene) {
  const uniforms = {
    zenith: { value: new T.Color() },
    rim: { value: new T.Color() },
    glow: { value: new T.Color() },
    sun: { value: new T.Vector3() },
    clouds: { value: 0 },
    bright: { value: 1 },
    bow: { value: 0 },
    city: { value: 0 },
    t: { value: 0 },
  }
  const sky = new T.Mesh(
    new T.SphereGeometry(4100, 36, 16),
    new T.ShaderMaterial({
      uniforms,
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: T.BackSide,
      depthWrite: false,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = 2
  const key = new T.DirectionalLight(0xffe5c8, 2.5)
  key.castShadow = true
  key.shadow.mapSize.set(1536, 1536)
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.5, far: 88 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.017
  key.shadow.bias = -0.00018
  key.shadow.radius = 2.25
  const fill = new T.HemisphereLight(0xfffaf1, 0xddb09c, 1.55)
  const lamp = new T.SpotLight(0xffedc4, 62, 27, 0.79, 0.68, 1.3)
  const fire = new T.PointLight(0xff6d22, 0, 6, 1.7)
  const fog = new T.FogExp2(0xf6d3b0, 0.00066)
  scene.fog = fog
  scene.add(sky, fill, key, key.target, lamp, lamp.target, fire)
  const rng = seededRandom(555)
  const particles = new Float32Array(1800)
  for (let i = 0; i < particles.length; i += 3) {
    particles[i] = rng() * 24 - 12
    particles[i + 1] = rng() * 14
    particles[i + 2] = rng() * 32 - 23
  }
  const seeds = particles.slice()
  let drift = 0,
    fall = 0
  const buffer = new T.BufferGeometry()
  const flakes = new T.BufferAttribute(particles, 3)
  buffer.setAttribute('position', flakes)
  const falling = new T.Points(
    buffer,
    new T.PointsMaterial({ size: 0.067, color: 0xe3efff, transparent: true, opacity: 0.77, depthWrite: false }),
  )
  falling.frustumCulled = false
  scene.add(falling)
  const sunDirection = new T.Vector3()
  let night = false
  let snow = false
  let wet = false
  return {
    lamp,
    apply(s: Sky, stage: Location['stage']) {
      const light = stageLight(s, stage)
      night = s === 'night'
      wet = s === 'rain'
      snow = snowing(s)
      const late = s === 'snowDusk'
      const evening = s === 'dusk'
      const warm = s === 'warm' || s === 'rainbow'
      const morning = s === 'morning' || s === 'frost'
      const overcast = wet || snow
      const a = ((light.azimuthDegrees - stage.bearing) * Math.PI) / 180
      const h = (light.elevationDegrees * Math.PI) / 180
      sunDirection.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h))
      uniforms.sun.value.copy(sunDirection)
      uniforms.zenith.value.set(
        night
          ? 0x0d1734
          : wet
            ? 0x5b6672
            : late
              ? 0x3f3d4b
              : snow
                ? 0xa3abb3
                : evening
                  ? 0x7088ad
                  : warm
                    ? 0x1f6cb4
                    : 0x1c66b4,
      )
      uniforms.rim.value.set(
        night
          ? 0x484d76
          : wet
            ? 0xc1c6c5
            : late
              ? 0x625c6c
              : snow
                ? 0xced3d7
                : evening
                  ? 0xecccba
                  : morning
                    ? 0xe3ebf2
                    : warm
                      ? 0xdde6ec
                      : 0xcfe1f4,
      )
      uniforms.glow.value.set(night || overcast ? 0 : evening ? 0xffb98a : warm ? 0xffdfad : 0xfff7ed)
      // Low storm cloud at 09:20 is one flat sheet.
      uniforms.clouds.value = late ? 0 : light.cloudCover
      uniforms.bright.value = night ? 0.021 : evening ? 0.8 : late ? 0.3 : overcast ? 0.65 : 1
      uniforms.city.value = stage.land === 'pass' && s === 'night' ? 1 : 0
      uniforms.bow.value = s === 'rainbow' ? 1 : 0
      key.color.set(
        night ? 0x93abff : overcast ? 0xe3eafc : evening ? 0xf0c4a8 : warm ? 0xffe4bd : morning ? 0xffe8c9 : 0xfff2dc,
      )
      key.intensity = night ? 0.78 : late ? 0.3 : overcast ? 0.63 : evening ? 1.35 : 3.2
      fill.color.set(night ? 0xa6b6ee : overcast ? 0xd3ddf5 : evening ? 0xced2e2 : 0xdfeeff)
      fill.groundColor.set(night ? 0x42394f : snow ? 0xb8c6d3 : evening ? 0x83746c : 0xd3c0ae)
      fill.intensity = night ? 0.93 : late ? 0.75 : overcast ? 1.84 : evening ? 1.95 : 1.89
      fog.color.copy(uniforms.rim.value)
      fog.density = night ? 0.0037 : wet ? 0.0035 : snow ? 0.0135 : evening ? 0.00132 : 0.0009
      if (night || evening) sunDirection.y = night ? 0.58 : 0.17
      lamp.visible = night || evening || snow
      falling.visible = overcast
      falling.material.size = snow ? 0.066 : 0.031
      falling.material.opacity = snow ? 0.82 : 0.53
      return light
    },
    update(
      camera: T.Camera,
      x: number,
      y: number,
      s: number,
      heading: number,
      fireAt: T.Vector3 | null,
      time: number,
      driveStep: number | null,
    ) {
      sky.position.copy(camera.position)
      uniforms.t.value = time
      key.target.position.set(x, y, -s - 3)
      key.position.copy(key.target.position).addScaledVector(sunDirection, 42)
      lamp.position.set(x, y + 0.96, -s - 1)
      lamp.target.position.set(x - Math.sin(heading) * 7, y - 0.24, -s - 8)
      fire.visible = !!fireAt
      if (fireAt) {
        fire.position.copy(fireAt)
        fire.intensity = 7 + Math.sin(time * 13)
      }
      if (!wet && !snow) return
      falling.position.set(x, y, -s)
      // Drive advances only during precipitation. In replay each particle
      // is evaluated from its seed and the film timestamp, even after a seek.
      const wind = snow ? 2.2 : 1.8
      const descent = snow ? 2 : 10
      if (driveStep !== null) {
        drift = (drift + driveStep * wind) % 24
        fall = (fall + driveStep * descent) % 14
      }
      const dx = driveStep === null ? (time * wind) % 24 : drift
      const dy = driveStep === null ? (time * descent) % 14 : fall
      for (let i = 0; i < particles.length; i += 3) {
        particles[i] = ((seeds[i] + 12 + dx) % 24) - 12
        particles[i + 1] = (seeds[i + 1] + 14 - dy) % 14
      }
      flakes.needsUpdate = true
    },
  }
}
