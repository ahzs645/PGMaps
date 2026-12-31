import {
  Camera,
  DoubleSide,
  Mesh,
  RedFormat,
  ShaderMaterial,
  WebGLRenderTarget,
  type BufferGeometry,
  type WebGLRenderer,
} from 'three'
import { CENTRE } from './sheets'
import type { CityUniforms } from './terrain'
import type { View } from './cityModel'

/** Project each building onto its own local ground plane. Combine the silhouettes into one mask, so
 * overlapping roofs never darken a street twice. Unlike a depth map, the mask is independent of the
 * camera, lens and cursor. This is illustrative sun shading. Terrain occlusion is not modelled. */
export function roofShadows(geometry: BufferGeometry, u: CityUniforms, span: number, size: number) {
  // As the painted ground: one mask over the whole model and one over its centre.
  const masks = [span, CENTRE * 2].map((width) => ({
    width,
    target: new WebGLRenderTarget(size, size, { format: RedFormat, depthBuffer: false }),
  }))
  const camera = new Camera()
  const material = new ShaderMaterial({
    uniforms: { sun: u.sun, cutoff: u.cutoff, widthM: { value: span } },
    side: DoubleSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: `
      attribute vec3 info;
      attribute float roofHeight;
      uniform float widthM,cutoff;
      uniform vec3 sun;
      void main(){
        vec2 p=position.xz-sun.xz*roofHeight/max(.05,sun.y);
        gl_Position=vec4(2.*p/widthM,info.y>cutoff||roofHeight<0.?2.:0.,1.);
      }`,
    fragmentShader: `
      void main(){gl_FragColor=vec4(1.);}
    `,
  })
  const projection = new Mesh(geometry, material)
  projection.frustumCulled = false
  const factor = { value: 0 }
  let key = ''
  return {
    uniforms: {
      whole: { value: masks[0].target.texture },
      middle: { value: masks[1].target.texture },
      factor,
    },
    update(renderer: WebGLRenderer, { shown, minute, mode, through, split }: View) {
      const { x, y, z } = u.sun.value
      factor.value =
        split === null && shown.buildings && shown.shadows && mode !== 'overview'
          ? Math.min(0.46, Math.max(0, y * 4))
          : 0
      if (!factor.value) return
      const current = [minute, x.toFixed(3), z.toFixed(3), through].join()
      if (current === key) return
      key = current
      const previous = renderer.getRenderTarget()
      for (const { width, target } of masks) {
        material.uniforms.widthM.value = width
        renderer.setRenderTarget(target)
        renderer.render(projection, camera)
      }
      renderer.setRenderTarget(previous)
    },
    dispose() {
      material.dispose()
      for (const { target } of masks) target.dispose()
    },
  }
}
