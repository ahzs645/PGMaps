/**
 * The part of a panorama that a camera sees, as an ordinary flat picture: it fills its box, and follows the camera as
 * it turns. The panorama is a picture of all round, 360 by 180 degrees; `reprojectEquirect` is the same on lists of
 * pixels. Loaded on demand, as it brings three.js.
 */
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

import { useElementSize } from '@/hooks/useElementSize'
import { cameraAxes, type PhotoPose } from '@/lib/photoMatching/photoPose'

import type { CameraAngles } from './photoScene'

function createPanorama(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas })
  const texture = new THREE.Texture()
  // Its rows and columns do not halve evenly, and a smaller copy would show a seam where the picture closes.
  Object.assign(texture, { minFilter: THREE.LinearFilter, generateMipmaps: false, wrapS: THREE.RepeatWrapping })
  const uniforms = {
    picture: { value: texture },
    /** The camera's right, down and forward in the panorama's own. */
    turn: { value: new THREE.Matrix3() },
    /** Half the picture over the focal length, across and down. */
    halves: { value: new THREE.Vector2() },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    vertexShader: 'varying vec2 at; void main(){ at=position.xy; gl_Position=vec4(position.xy,0.,1.); }',
    // The picture's own colours go through as they are.
    fragmentShader: `uniform sampler2D picture; uniform mat3 turn; uniform vec2 halves; varying vec2 at;
      void main(){ vec3 way=turn*vec3(at.x*halves.x,-at.y*halves.y,1.);
        vec2 place=vec2(.5+atan(way.x,way.z)/${(2 * Math.PI).toFixed(8)},.5-atan(way.y,length(way.xz))/${Math.PI.toFixed(8)});
        gl_FragColor=vec4(texture2D(picture,place).rgb,1.); }`,
  })
  const geometry = new THREE.PlaneGeometry(2, 2)
  const scene = new THREE.Scene()
  const quad = new THREE.Mesh(geometry, material)
  quad.frustumCulled = false
  scene.add(quad)
  const lens = new THREE.Camera()
  return {
    show(image: HTMLImageElement) {
      texture.image = image
      texture.needsUpdate = true
    },
    draw(camera: PhotoPose, facing: CameraAngles, width: number, height: number, ratio: number) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      const [look, own] = [camera, facing].map(cameraAxes)
      const rows = [own.right, own.down, own.forward].flatMap((axis) =>
        [look.right, look.down, look.forward].map((way) => axis[0] * way[0] + axis[1] * way[1] + axis[2] * way[2]),
      )
      uniforms.turn.value.fromArray(rows).transpose()
      uniforms.halves.value.set(camera.width / 2 / camera.focalPx, camera.height / 2 / camera.focalPx)
      renderer.render(scene, lens)
    },
    dispose() {
      for (const one of [texture, geometry, material, renderer]) one.dispose()
    },
  }
}

export default function PanoramaView({
  src,
  alt,
  camera,
  facing,
}: {
  src: string
  alt: string
  /** What is looked at, in the shape of the box. */
  camera: PhotoPose
  /** The way the middle of the panorama looks. */
  facing: CameraAngles
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = useElementSize(canvas, { box: 'content' })
  const [view, setView] = useState<ReturnType<typeof createPanorama>>()
  const [shown, setShown] = useState<HTMLImageElement>()
  useEffect(() => {
    if (!canvas.current) return
    let made: ReturnType<typeof createPanorama> | undefined
    try {
      made = createPanorama(canvas.current)
    } catch {
      // No 3D drawing here: the box stays empty, and the page says so of the model.
    }
    setView(made)
    return () => made?.dispose()
  }, [])
  useEffect(() => {
    let here = true
    const image = new Image()
    image.src = src
    image.decode().then(
      () => here && setShown(image),
      () => undefined,
    )
    return () => {
      here = false
    }
  }, [src])
  useEffect(() => {
    if (view && shown) view.show(shown)
  }, [view, shown])
  useEffect(() => {
    if (view && shown && width && height) view.draw(camera, facing, width, height, Math.min(window.devicePixelRatio, 2))
  }, [view, shown, camera, facing, width, height])
  return <canvas ref={canvas} role="img" aria-label={alt} className="block size-full" />
}
