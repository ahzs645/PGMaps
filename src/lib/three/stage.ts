import { MOUSE, TOUCH, Vector2, type WebGLRenderer } from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'

/** What a drawn-on-request three.js picture needs round its own scene, camera and materials. */

/** One frame per request, however often it is asked for. `draw` may ask for the next one. */
export function frameLoop(draw: (time: number) => void) {
  let id = 0
  let stopped = false
  return {
    request() {
      if (stopped || id) return
      id = requestAnimationFrame((time) => {
        id = 0
        draw(time)
      })
    },
    stop() {
      stopped = true
      cancelAnimationFrame(id)
    },
  }
}

/** The screen's own pixels, up to a ratio and, for a large or dense screen, a number of pixels in all. */
export function pixelRatio(width: number, height: number, most = 2, pixels = Infinity) {
  return Math.min(most, devicePixelRatio, Math.sqrt(pixels / (width * height)))
}

/** The canvas's CSS box belongs to the page, so only its drawing buffer changes here. */
export function sizeRenderer(renderer: WebGLRenderer, width: number, height: number, most?: number, pixels?: number) {
  const ratio = pixelRatio(width, height, most, pixels)
  renderer.setPixelRatio(ratio)
  renderer.setSize(width, height, false)
  return ratio
}

/** A place in a view from its top left corner, as the -1 to 1 square a `Raycaster` reads. */
export function viewPoint(x: number, y: number, width: number, height: number, into = new Vector2()) {
  return into.set((2 * x) / width - 1, 1 - (2 * y) / height)
}

/** What moves a scene someone travels over, in the words its help text uses. */
export const DRAG_HELP =
  'Drag to move. Hold Shift and drag, or right-drag, to turn and tilt. On a touch screen one finger moves and two turn.'

/** Moves a scene as a map moves: a drag slides the ground, and Shift + drag (or the right button) turns the view.
 * `OrbitControls` swaps the two itself while Shift is held. A single object to look round keeps its own way: a drag turns it. */
export function dragToMove(controls: OrbitControls) {
  controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }
  controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE }
  controls.screenSpacePanning = false
}

type Part = { geometry: { dispose(): void }; material: { dispose(): void } | { dispose(): void }[] }

export function disposeParts(parts: Iterable<Part>) {
  for (const { geometry, material } of parts) {
    geometry.dispose()
    for (const each of Array.isArray(material) ? material : [material]) each.dispose()
  }
}
