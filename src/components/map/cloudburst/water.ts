import * as THREE from 'three'
import type { Runoff } from '@/lib/cloudburst/runoff'
import { drawChannels, type Landscape } from './landscape'
import { coverage, margin, paddedSize, size } from '@/lib/cloudburst/navigation'

// Cap the two padded textures at 2048² on both desktop and Field.
export const textureWidth = 2048

// A periodic noise tile. Advection moves the same highlights through bends
// instead of scrolling a stripe pattern over the entire map.
function grain() {
  const pixels = new Uint8Array(128 * 128)
  let seed = 719
  for (let i = 0; i < pixels.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223
    pixels[i] = seed >>> 24
  }
  const noise = new THREE.DataTexture(pixels, 128, 128, THREE.RedFormat)
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping
  noise.minFilter = noise.magFilter = THREE.LinearFilter
  noise.needsUpdate = true
  return noise
}

function field(pixels: Uint8Array<ArrayBufferLike>, width: number) {
  const texture = new THREE.DataTexture(pixels, width, width, THREE.RGBAFormat)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

// UV is north-down here, including on the lip of each waterfall. Terrain
// samples live on grid nodes, so sample the centre of the corresponding texel.
const samples = `
  uniform sampler2D mask, current, rain, grain;
  uniform float clock;
  uniform vec2 slide;
  vec2 padded(vec2 p){ return (p+${margin})/${coverage}; }
  vec2 node(vec2 p){ return (p * ${size - 1}. + 0.5) / ${size}.; }
  vec4 shore(vec2 p){ return texture2D(mask,padded(vec2(p.x,1.-p.y))); }
  vec4 runoff(vec2 p){
    if(any(lessThan(p,vec2(0.)))||any(greaterThan(p,vec2(1.)))) return vec4(0.);
    return texture2D(rain,node(p));
  }
  vec2 river(vec2 p){
    vec3 v=texture2D(current,(padded(p)*${paddedSize - 1}.+.5)/${paddedSize}.).rgb;
    return (v.rg*2.-1.)*v.b;
  }
`

export const waterShader =
  samples +
  `
  float flecks(vec2 p,vec2 velocity,float phase){
    vec2 q=p-velocity*phase;
    // Elongate highlights along the direction of the flow.
    vec2 stepAlong=velocity*.065;
    float a=texture2D(grain,q*1.2).r;
    float b=texture2D(grain,(q-stepAlong)*1.2).r;
    float c=texture2D(grain,(q+stepAlong)*1.2).r;
    float d=texture2D(grain,q*3.1).r;
    return .34*a+.23*(b+c)+.2*d;
  }
  vec3 waterColor(vec2 p,vec3 ground){
    vec4 mapWater=shore(p);
    vec4 storm=runoff(p);
    float coverage=max(mapWater.a,smoothstep(.002,.135,storm.r));
    if(coverage<.003) return ground;
    vec2 travel=mix((storm.gb*2.-1.)*.076,river(p)*mapWater.r*.044,mapWater.a);
    float speed=min(1.,length(travel)*23.);
    // Stagger two samples by half a cycle to hide the wrap at each reset.
    float t=fract(clock*.82);
    float s=fract(t+.5);
    vec2 drift=vec2(.0013,-.001)*clock*(1.-speed);
    float glint=mix(flecks(p+drift,travel,t),flecks(p+drift,travel,s),abs(t*2.-1.));
    vec3 water=mix(vec3(.348,.693,.745),vec3(.107,.48,.576),.31+.45*storm.r);
    water=mix(water,vec3(.083,.245,.43),smoothstep(.18,.98,storm.r)*.91);
    water+=vec3(.11,.09,.075)*(glint-.5);
    water=mix(water,vec3(.91,1.,.99),smoothstep(.49,.88,glint)*(.18+.52*speed));
    // Whitewater where the runoff accelerates. Deep basins stay blue.
    float foam=smoothstep(.58,.89,glint)*speed*storm.r;
    water=mix(water,vec3(.86,.966,1.),foam*.78);
    water+=vec3(.025,.046,.052)*(1.-coverage);
    return mix(ground,water,coverage*.96);
  }
`

export function waterSurface(data: Landscape, flow: Runoff) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = textureWidth
  const { field: directions, visible } = drawChannels(canvas.getContext('2d')!, data)
  const mask = new THREE.CanvasTexture(canvas)
  const current = field(directions.pixels, paddedSize)
  const pixels = new Uint8Array(size * size * 4)
  const rain = field(pixels, size)
  const noise = grain()
  const uniforms = {
    mask: { value: mask },
    current: { value: current },
    rain: { value: rain },
    grain: { value: noise },
    clock: { value: 0 },
    slide: { value: new THREE.Vector2() },
  }
  function updateWater() {
    for (let i = 0; i < flow.water.length; i++) {
      const k = i * 4
      pixels[k] = Math.min(255, Math.sqrt(flow.water[i]) * 435)
      pixels[k + 1] = 128 + flow.east[i] * 127
      pixels[k + 2] = 128 + flow.south[i] * 127
      // The perimeter is open. Hold a short tail after a pulse clears it.
      pixels[k + 3] = flow.volume ? Math.max(pixels[k], pixels[k + 3] * 0.84) : 0
    }
    rain.needsUpdate = true
  }
  return {
    visible,
    uniforms,
    updateWater,
    dispose() {
      mask.dispose()
      current.dispose()
      rain.dispose()
      noise.dispose()
    },
  }
}

// Four vertical curtains sharing the exact top boundary vertices. Only
// outward-moving mapped channels and wet outlet cells emit a falling sheet.
// The horizontal motion is linear in time, gravity quadratic.
export function waterfalls(
  lip: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  edges: number[],
  uniforms: ReturnType<typeof waterSurface>['uniforms'],
) {
  const positions: number[] = [],
    attributes: number[] = [],
    indices: number[] = []
  const subdivisions = 12
  const sideLength = size - 1
  for (let side = 0; side < 4; side++) {
    const nx = [0, 1, 0, -1][side],
      nz = [-1, 0, 1, 0][side]
    for (let i = 0; i <= sideLength; i++) {
      const index = edges[side * size + i]
      const x = lip.getX(index),
        z = lip.getZ(index)
      for (let j = 0; j <= subdivisions; j++) {
        const t = j / subdivisions
        const distance = 0.00035 + 0.018 * t
        const k = positions.length / 3
        positions.push(x + distance * nx, lip.getY(index) + 0.001 - 0.12 * t * t, z + distance * nz)
        attributes.push(x + 0.5, z + 0.5, t, i / sideLength)
        if (i && j) {
          const a = k - subdivisions - 1
          indices.push(a - 1, a, k, k, k - 1, a - 1)
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('fall', new THREE.Float32BufferAttribute(attributes, 4))
  geometry.setIndex(indices)
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms,
    vertexShader: `
      attribute vec4 fall;
      varying vec4 coord;
      varying vec2 outward;
      void main(){
        coord=fall;
        outward=normalize(position.xz-(fall.xy-.5));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      samples +
      `
      varying vec4 coord;
      varying vec2 outward;
      void main(){
        vec2 p=coord.xy+slide;
        vec4 ink=shore(p);
        float outlet=smoothstep(.02,.36,dot(river(p),outward));
        float amount=max(ink.a*ink.r*outlet,smoothstep(.014,.22,runoff(p).a));
        if(amount<.003) discard;
        float age=coord.z;
        float x=coord.w;
        float thread=texture2D(grain,vec2(x*6.,(age-clock*1.45)*.14)).r;
        float mist=texture2D(grain,vec2(x*2.2,(age-clock*1.45)*.061)).r;
        float sparkle=smoothstep(.35,.93,thread*.7+mist*.53);
        vec3 water=mix(vec3(.31,.68,.76),vec3(.96,1.,1.),sparkle);
        float taper=1.-smoothstep(.46,1.,age);
        gl_FragColor=vec4(water,amount*taper*(.76+.24*sparkle)*mix(1.,sparkle,age));
      }`,
  })
  const mesh = new THREE.Mesh(geometry, material)
  const curtain = geometry.getAttribute('position')
  return {
    mesh,
    align() {
      for (let i = 0; i < curtain.count; i += subdivisions + 1) {
        const row = i / (subdivisions + 1)
        const shift = lip.getY(edges[row]) + 0.001 - curtain.getY(i)
        for (let j = i; j <= i + subdivisions; j++) curtain.setY(j, curtain.getY(j) + shift)
      }
      curtain.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
