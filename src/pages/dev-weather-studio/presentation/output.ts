import { captureKey, frameAvailable, frameSize, makeFrame, mapFrameClock } from './capture'
import type { Scene } from './types'

const blocked = 'The browser blocked the output window. Allow pop-ups for PGMaps and try again.'

// Called directly by the user's click. Never load a URL or copy page scripts
// into the output. Revoke opener access before exposing the second window.
export function openOutput(
  read: () => Scene | null,
  ink: () => HTMLCanvasElement | null,
  ended: (reason?: unknown) => void,
) {
  let popup: Window | null
  try {
    popup = window.open('', '_blank', 'popup,width=1080,height=700')
  } catch {
    throw new Error(blocked)
  }
  if (!popup || popup === window || popup.closed) throw new Error(blocked)
  const output = popup
  let doc: Document
  try {
    output.opener = null
    doc = output.document
  } catch {
    throw new Error(blocked)
  }
  const canvas = doc.createElement('canvas')
  let active = true
  let animation = 0
  let watcher = 0
  let last = -Infinity
  let source: HTMLCanvasElement | null = null
  let preset: Scene['preset'] | undefined
  let compositor: ReturnType<typeof makeFrame> | undefined
  let clock: ReturnType<typeof mapFrameClock> | undefined

  // A WindowProxy can survive navigation. A new document belongs to the
  // viewer, even if it happens to be on the same origin.
  function owned() {
    try {
      return !output.closed && output.document === doc
    } catch {
      return false
    }
  }
  function release(close: boolean) {
    if (!active) return
    active = false
    window.clearInterval(watcher)
    window.removeEventListener('pagehide', leaving)
    clock?.dispose()
    if (owned()) {
      output.cancelAnimationFrame(animation)
      output.removeEventListener('pagehide', detached)
      if (close) output.close()
    }
  }
  function dispose() {
    release(true)
  }
  function leaving() {
    if (!active) return
    dispose()
    ended()
  }
  function detached() {
    if (!active) return
    release(false)
    ended()
  }
  function check() {
    if (!owned() || !canvas.isConnected) detached()
    return active
  }

  function draw(scene: Scene) {
    const next = scene.mode === 'map' ? scene.map?.getCanvas() : scene.stormCanvasRef.current
    if (!next?.width || !next.height || !next.clientWidth || !next.clientHeight) return
    if (!clock || source !== next) {
      clock?.dispose()
      compositor = undefined
      clock = mapFrameClock(scene.mode === 'map' ? scene.map : null, '')
      source = next
    }
    if (!frameAvailable(scene)) {
      clock.invalidate()
      return
    }
    if (!clock.ready(captureKey(scene))) return
    const size = frameSize(next.width, next.height, true, scene.preset === 'uhd' ? 'landscape' : scene.preset)
    if (!compositor || preset !== scene.preset || canvas.width !== size.width || canvas.height !== size.height) {
      compositor = makeFrame(scene, true, size, canvas)
      preset = scene.preset
    }
    compositor.draw(scene, ink())
  }
  function paint(now: number) {
    if (!check()) return
    try {
      const interval = 1000 / 15
      if (now - last >= interval) {
        const scene = read()
        if (scene) draw(scene)
        else clock?.invalidate()
        last = now
      }
      animation = output.requestAnimationFrame(paint)
    } catch (error) {
      dispose()
      ended(error)
    }
  }
  try {
    doc.title = 'PGMaps · Clean weather output'
    doc.body.style.cssText = 'margin:0;background:#0a111b;overflow:hidden'
    canvas.style.cssText = 'display:block;width:100vw;height:100vh;object-fit:contain'
    canvas.setAttribute('aria-label', 'Weather Studio clean output')
    doc.body.replaceChildren(canvas)
    output.addEventListener('pagehide', detached)
    window.addEventListener('pagehide', leaving)
    // Some browsers stop animation callbacks before notifying about close.
    watcher = window.setInterval(check, 1000)
    animation = output.requestAnimationFrame(paint)
    return { dispose }
  } catch {
    dispose()
    throw new Error(blocked)
  }
}
