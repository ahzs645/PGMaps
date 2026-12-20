import * as THREE from 'three'
import { shadeGrid } from '@pgmaps/geo-toolkit/terrain'
import { createLocalMesh } from '@pgmaps/geo-toolkit/local-scene'
import { clamp, ramp, type Options } from '@/lib/cloudburst/model'
import { Runoff } from '@/lib/cloudburst/runoff'
import { drawDetail, size, type Label, type Landscape } from './landscape'
import { waterShader, waterSurface, waterfalls } from './water'

// The side faces share the terrain's upper edge and a horizontal base.
// Use separate vertices at corners to preserve the lighting break.
function cutaway(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const edges: number[] = []
  const last = size * size - 1
  for (let i = 0; i < size - 1; i++) edges.push(i)
  for (let i = 0; i < size - 1; i++) edges.push((i + 1) * size - 1)
  for (let i = 0; i < size - 1; i++) edges.push(last - i)
  for (let i = 0; i < size - 1; i++) edges.push(last - (i + 1) * size + 1)
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  for (let side = 0; side < 4; side++) {
    const light = [0.94, 0.81, 1, 0.88][side]
    for (let col = 0; col < size; col++) {
      const i = edges[(side * (size - 1) + col) % edges.length]
      const x = pos.getX(i),
        z = pos.getZ(i),
        j = positions.length / 3
      positions.push(x, pos.getY(i), z, x, -0.05, z)
      colors.push(157 * light, 100 * light, 49 * light, 115 * light, 65 * light, 31 * light)
      if (col) indices.push(j - 2, j, j - 1, j, j + 1, j - 1)
    }
  }
  const mesh = createLocalMesh({
    positions: Float32Array.from(positions),
    colors: Uint8Array.from(colors),
    indices: Uint16Array.from(indices),
  })
  mesh.object.material[0].side = THREE.FrontSide
  return { mesh, edges }
}

// A soft, raking light over a warm relief. Smooth the display only. The
// readout and runoff always retain the original GeoToolkit elevation samples.
function lighting(ground: Float32Array, cellWidth: number, exaggeration: number) {
  const elevations = ground.map((h, i) => {
    if (i < size || i >= ground.length - size || i % size === 0 || i % size === size - 1) return h
    return (4 * h + ground[i + 1] + ground[i - 1] + ground[i + size] + ground[i - size]) / 8
  })
  const raster = { width: size, height: size, cellSizeMeters: cellWidth, elevations }
  const sun = shadeGrid(raster, { altitudeDegrees: 40, azimuthDegrees: 305 }, { zFactor: exaggeration })
  const sky = shadeGrid(raster, { altitudeDegrees: 78, azimuthDegrees: 15 }, { zFactor: exaggeration * 0.8 })
  const flat = 0.68 * Math.sin((40 * Math.PI) / 180) + 0.32 * Math.sin((78 * Math.PI) / 180)
  const light = sun.map((v, i) => 1 + 0.61 * (0.68 * v + 0.32 * sky[i] - flat))
  return { elevations, light }
}

export function relief(data: Landscape, options: Options) {
  const { ground, min, max, metres } = data
  const cellWidth = metres / (size - 1)
  const flow = new Runoff(ground, cellWidth)
  const range = Math.max(1, max - min)
  const height = clamp((range / metres) * 3.35, 0.048, 0.19)
  const { elevations, light } = lighting(ground, cellWidth, (height * metres) / range)
  const mesh = new THREE.PlaneGeometry(1, 1, size - 1, size - 1)
  mesh.rotateX(-Math.PI / 2)
  const pos = mesh.getAttribute('position')
  const heightAt = (u: number, v: number) =>
    pos.getY(Math.round(clamp(v) * (size - 1)) * size + Math.round(clamp(u) * (size - 1)))
  for (let i = 0; i < ground.length; i++) pos.setY(i, ((elevations[i] - min) / range) * height)
  mesh.setAttribute('light', new THREE.BufferAttribute(light, 1))
  const detail = document.createElement('canvas')
  detail.width = detail.height = 1536
  const ink = detail.getContext('2d')!
  const overlay = new THREE.CanvasTexture(detail)
  overlay.anisotropy = 4
  const water = waterSurface(data, flow)
  const group = new THREE.Group()
  const surface = new THREE.Mesh(
    mesh,
    new THREE.ShaderMaterial({
      uniforms: {
        ...water.uniforms,
        ramp: { value: ramp.map((c) => new THREE.Color(c).convertLinearToSRGB()) },
        overlay: { value: overlay },
        relief: { value: height },
        spot: { value: new THREE.Vector3() },
      },
      vertexShader: `
      attribute float light;
      varying vec2 coords;
      varying float shade,h;
      void main(){
        coords=uv;
        shade=light;
        h=position.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader:
        waterShader +
        `
      uniform sampler2D overlay;
      uniform vec3 ramp[6],spot;
      uniform float relief;
      varying float shade,h;
      varying vec2 coords;
      void main(){
        float r=clamp(h/relief,0.,.9999)*5.;
        int k=int(r);
        vec3 tone=mix(ramp[k],ramp[k+1],fract(r));
        vec4 ink=texture2D(overlay,coords);
        tone=mix(tone,ink.rgb,ink.a);
        tone*=min(1.,shade);
        tone=mix(tone,vec3(1.,.993,.914),max(0.,shade-1.)*2.);
        vec2 uv=vec2(coords.x,1.-coords.y);
        tone=waterColor(uv,tone);
        if(spot.z>0.){
          float d=distance(uv,spot.xy)/spot.z;
          tone*=1.-vec3(.21,.17,.09)*(1.-smoothstep(.1,1.22,d));
        }
        gl_FragColor=vec4(tone,1.);
      }`,
    }),
  )
  const sides = cutaway(pos)
  const falls = waterfalls(pos, sides.edges, water.uniforms)
  group.add(surface, sides.mesh.object, falls.mesh)
  let labels: Label[] = []
  function paint(settings: Options) {
    labels = drawDetail(ink, data, settings)
    overlay.needsUpdate = true
  }
  paint(options)
  return {
    group,
    flow,
    data,
    surface,
    heightAt,
    height,
    paint,
    get labels() {
      return labels
    },
    hasWater: water.visible,
    updateWater: water.updateWater,
    dispose() {
      mesh.dispose()
      surface.material.dispose()
      sides.mesh.dispose()
      falls.dispose()
      overlay.dispose()
      water.dispose()
    },
  }
}
export type Relief = ReturnType<typeof relief>
