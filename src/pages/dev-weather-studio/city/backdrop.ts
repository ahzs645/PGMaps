import * as T from 'three'

/**
 * Wind and rain never move the buildings. Cache colour AND depth, so the
 * next frame can draw only the particles and field while still hiding
 * anything behind a wall. A camera or light change invalidates both.
 */
export function backdrop(renderer: T.WebGLRenderer, city: T.Scene, camera: T.Camera) {
  const depth = new T.DepthTexture(1, 1)
  const target = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthTexture: depth,
    samples: Math.min(renderer.capabilities.maxSamples, 2),
  })
  const sky = new T.Color()
  const scene = new T.Scene()
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { image: { value: target.texture }, depth: { value: depth }, sky: { value: sky } },
      vertexShader: `
    varying vec2 sampleAt;
    void main() {
      sampleAt = uv;
      gl_Position = vec4(position.xy, 0., 1.);
    }`,
      fragmentShader: `
    varying vec2 sampleAt;
    uniform sampler2D image;
    uniform vec3 sky;
    uniform sampler2D depth;
    void main() {
      gl_FragDepth = texture2D(depth, sampleAt).x;
      gl_FragColor = gl_FragDepth == 1. ? vec4(sky, 1.) : texture2D(image, sampleAt);
      #include <colorspace_fragment>
    }`,
    }),
  )
  quad.frustumCulled = false
  scene.add(quad)
  let valid = false
  const size = new T.Vector2()
  return {
    invalidate() {
      valid = false
    },
    draw() {
      if (!valid) {
        renderer.getClearColor(sky)
        renderer.getDrawingBufferSize(size)
        target.setSize(size.x, size.y)
        renderer.setRenderTarget(target)
        renderer.clear()
        renderer.render(city, camera)
        renderer.setRenderTarget(null)
        valid = true
      }
      renderer.clear()
      renderer.render(scene, ortho)
    },
    dispose() {
      target.dispose()
      quad.geometry.dispose()
      quad.material.dispose()
    },
  }
}
