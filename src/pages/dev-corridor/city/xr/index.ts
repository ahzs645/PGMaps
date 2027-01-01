import type { Scene, WebGLRenderer } from 'three'
import type { cityCamera } from '../camera'
import type { cityNetworks } from '../networks'
import type { Drawing } from '../scene'
import type { XY } from '../sceneData'
import type { CityUniforms, Ground } from '../terrain'
import { vrSession } from './session'

export interface XRHost {
  scene: Scene
  renderer: WebGLRenderer
  ground: Ground
  controls: Pick<ReturnType<typeof cityCamera>, 'pose' | 'stop'>
  networks: Pick<ReturnType<typeof cityNetworks>, 'resize' | 'show'>
  u: CityUniforms
  lens(): XY
  drawing(): Pick<Drawing, 'view' | 'selected' | 'focus'> | undefined
  paint(): void
}

/** Reuse this canvas and these GPU resources. Desktop resizes wait for Three to return the framebuffer. */
export function cityVR(host: XRHost) {
  let pending: [number, number, number] | null = null
  const session = vrSession({
    request() {
      const drawing = host.drawing()
      if (!navigator.xr || !drawing || drawing.view.split !== null) throw Error('The city is not ready for VR.')
      return navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local'] })
    },
    async load() {
      const { present } = await import('./present')
      return (session, fail) => present(host, session, fail)
    },
    resume() {
      if (pending) {
        const [w, h, dpr] = pending
        host.renderer.setPixelRatio(dpr)
        host.renderer.setSize(w, h, false)
        host.networks.resize(w, h, dpr)
        pending = null
      }
      host.paint()
    },
  })
  return {
    ...session,
    resize(w: number, h: number, dpr: number) {
      pending = [w, h, dpr]
    },
  }
}
