import type { LabelBox } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { home, screen, type View } from './model'

export type Camera = { view: View; ratio: number }
export type Painting = Camera & { bitmap: ImageBitmap; blank: ImageBitmap }
export function controls(v: View, reading: boolean): LabelBox[] {
  return [
    {
      x: v.width / 2,
      y: v.height - (reading ? 76 : 47),
      width: Math.min(v.width - 24, reading ? 500 : 320),
      height: reading ? 105 : 48,
    },
    { x: v.width - 77, y: 43, width: 106, height: 39 },
  ]
}
// Add an equal whole-pixel border on both sides. Rounding the total
// instead can shift a settled terrain bitmap by half a pixel and blur ink.
const padded = (length: number) => length + 2 * Math.ceil(length * 0.09)
const matches = (a: Camera, b: Camera) =>
  a.ratio === b.ratio &&
  a.view.width === b.view.width &&
  a.view.height === b.view.height &&
  Math.abs(a.view.scale - b.view.scale) < 1e-7 &&
  Math.abs(a.view.at[0] - b.view.at[0]) < 1e-7 &&
  Math.abs(a.view.at[1] - b.view.at[1]) < 1e-7

// Keep a border around the terrain for short pans.
export function surface() {
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d', { alpha: false })!
  return ({ view, ratio }: Camera) => {
    const width = padded(view.width)
    const height = padded(view.height)
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    context.setTransform(w / width, 0, 0, h / height, 0, 0)
    return { canvas, context, view: { ...view, width, height } }
  }
}

// At most one request per worker. On completion, repaint reads the map's
// current camera, skipping all intermediate positions during a long drag.
export function workerLayer(signal: AbortSignal, worker: Worker, source: unknown, transfer: Transferable[]) {
  const invalidate = () => repaint?.()
  let overview: Painting | undefined
  let current: Painting | undefined
  let repaint: (() => void) | undefined
  let busy = true
  let update = 0
  let settle = 0
  let deferred: Camera | undefined
  function cancelPending() {
    cancelAnimationFrame(update)
    clearTimeout(settle)
    deferred = undefined
  }
  const stencil = document.createElement('canvas')
  const mask = stencil.getContext('2d')!
  function startMask(c: CanvasRenderingContext2D) {
    if (stencil.width !== c.canvas.width || stencil.height !== c.canvas.height) {
      stencil.width = c.canvas.width
      stencil.height = c.canvas.height
    } else {
      mask.resetTransform()
      mask.clearRect(0, 0, stencil.width, stencil.height)
    }
    mask.globalAlpha = 1
    mask.globalCompositeOperation = 'source-over'
    mask.setTransform(c.getTransform())
    return mask
  }
  function revealPaper(c: CanvasRenderingContext2D, view: View) {
    const layer = current!
    const [x, y] = screen(view, layer.view.at)
    const k = view.scale / layer.view.scale
    const width = padded(layer.view.width) * k,
      height = padded(layer.view.height) * k
    mask.setTransform(c.getTransform())
    mask.globalAlpha = 1
    mask.globalCompositeOperation = 'source-in'
    mask.drawImage(layer.blank, x - width / 2, y - height / 2, width, height)
    c.save()
    c.resetTransform()
    c.globalAlpha = 1
    c.globalCompositeOperation = 'destination-over'
    c.drawImage(stencil, 0, 0)
    c.restore()
  }
  const ready = (view: View, ratio: number) => !!current && matches(current, { view, ratio })
  function close(layer?: Painting) {
    layer?.bitmap.close()
    layer?.blank.close()
  }
  function dispose() {
    cancelPending()
    worker.terminate()
    close(current)
    if (overview !== current) close(overview)
    repaint = undefined
  }
  function subscribe(redraw: () => void) {
    repaint = redraw
    return () => {
      cancelPending()
      repaint = undefined
    }
  }
  function draw(c: CanvasRenderingContext2D, camera: Camera) {
    cancelAnimationFrame(update)
    if (deferred && !matches(deferred, camera)) cancelPending()
    const { view } = camera
    const layer = current!
    const ready = matches(layer, camera)
    const [x, y] = screen(view, layer.view.at)
    const k = view.scale / layer.view.scale
    if (!ready && !busy && !deferred) {
      const request = () => {
        deferred = undefined
        busy = true
        worker.postMessage(camera)
      }
      // A bitmap can cover small movements. Rebuild immediately on large
      // changes and always at the final camera, even after a very short pan.
      const reusable =
        layer.ratio === camera.ratio &&
        layer.view.width === view.width &&
        layer.view.height === view.height &&
        k > 0.87 &&
        k < 1.15 &&
        Math.abs(x - view.width / 2) < view.width * 0.065 &&
        Math.abs(y - view.height / 2) < view.height * 0.065
      if (reusable) {
        deferred = camera
        settle = window.setTimeout(request, 80)
      } else request()
    }
    const w = padded(layer.view.width) * k
    const h = padded(layer.view.height) * k
    if (
      overview &&
      layer !== overview &&
      (w < view.width + 2 * Math.abs(x - view.width / 2) || h < view.height + 2 * Math.abs(y - view.height / 2))
    ) {
      const [ox, oy] = screen(view, overview.view.at)
      const scale = view.scale / overview.view.scale
      const ow = padded(overview.view.width) * scale,
        oh = padded(overview.view.height) * scale
      c.drawImage(overview.bitmap, ox - ow / 2, oy - oh / 2, ow, oh)
    }
    c.drawImage(layer.bitmap, x - w / 2, y - h / 2, w, h)
    return { ready }
  }
  return new Promise<{
    startMask: typeof startMask
    revealPaper: typeof revealPaper
    draw: typeof draw
    ready: typeof ready
    subscribe: typeof subscribe
    invalidate: typeof invalidate
  }>((resolve, reject) => {
    if (signal.aborted) {
      dispose()
      reject(signal.reason)
      return
    }
    signal.addEventListener(
      'abort',
      () => {
        dispose()
        reject(signal.reason)
      },
      { once: true },
    )
    worker.onerror = (event) => {
      // A later worker failure must not close the bitmap still on screen.
      if (current) {
        worker.terminate()
        busy = true
        return
      }
      dispose()
      reject(new Error(event.message))
    }
    worker.onmessage = ({ data }: MessageEvent<Painting>) => {
      if (signal.aborted) {
        close(data)
        return
      }
      const first = !current
      if (current !== overview) close(current)
      busy = false
      current = data
      if (first) {
        overview = data
        resolve({ draw, ready, subscribe, invalidate, startMask, revealPaper })
      } else update = requestAnimationFrame(invalidate)
    }
    const view = home(innerWidth, innerHeight)
    worker.postMessage({ source, view, ratio: Math.min(devicePixelRatio, 2) }, transfer)
  })
}
