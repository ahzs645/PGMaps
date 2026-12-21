import { createLabelLayout, type LabelBox, type PlacedLabel } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { coordinates, home, screen, type Point, type View } from './model'
import type { Gloss } from './lettering'

export type Camera = { view: View; ratio: number; key?: string; obstacles?: LabelBox[] }
export type Painting = { view: View; ratio: number; key?: string; bitmap: ImageBitmap; hits?: PlacedLabel<Gloss>[] }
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
const overscan = 1.18
const matches = (a: Camera, b: Camera) =>
  a.key === b.key &&
  a.ratio === b.ratio &&
  a.view.width === b.view.width &&
  a.view.height === b.view.height &&
  Math.abs(a.view.scale - b.view.scale) < 1e-7 &&
  Math.abs(a.view.at[0] - b.view.at[0]) < 1e-7 &&
  Math.abs(a.view.at[1] - b.view.at[1]) < 1e-7

// Workers reuse the backing store. Only terrain gets an extra border for
// short pans, since label placement depends on the actual viewport edges.
export function surface(opaque: boolean) {
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d', { alpha: !opaque })!
  return ({ view, ratio }: Camera) => {
    const width = opaque ? Math.ceil(view.width * overscan) : view.width
    const height = opaque ? Math.ceil(view.height * overscan) : view.height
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
export function workerLayer(
  signal: AbortSignal,
  worker: Worker,
  source: unknown,
  transfer: Transferable[],
  opaque: boolean,
) {
  const invalidate = () => repaint?.()
  let overview: Painting | undefined
  let current: Painting | undefined
  let layout: ReturnType<typeof createLabelLayout<Gloss>> | undefined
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
  function dispose() {
    cancelPending()
    worker.terminate()
    current?.bitmap.close()
    if (overview !== current) overview?.bitmap.close()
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
        layer.key === camera.key &&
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
    const w = (opaque ? Math.ceil(layer.view.width * overscan) : layer.view.width) * k
    const h = (opaque ? Math.ceil(layer.view.height * overscan) : layer.view.height) * k
    if (
      overview &&
      layer !== overview &&
      (w < view.width + 2 * Math.abs(x - view.width / 2) || h < view.height + 2 * Math.abs(y - view.height / 2))
    ) {
      const [ox, oy] = screen(view, overview.view.at)
      const scale = view.scale / overview.view.scale
      const ow = Math.ceil(overview.view.width * overscan) * scale,
        oh = Math.ceil(overview.view.height * overscan) * scale
      c.drawImage(overview.bitmap, ox - ow / 2, oy - oh / 2, ow, oh)
    }
    c.drawImage(layer.bitmap, x - w / 2, y - h / 2, w, h)
    // Hit targets travel with the last completed bitmap until it is replaced.
    const placed = layout
    return { ready, hit: (point: Point) => placed?.hit(screen(layer.view, coordinates.fromScreen(view, point)), 8 / k) }
  }
  return new Promise<{ draw: typeof draw; subscribe: typeof subscribe; invalidate: typeof invalidate }>(
    (resolve, reject) => {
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
          data.bitmap.close()
          return
        }
        const first = !current
        if (current !== overview) current?.bitmap.close()
        busy = false
        current = data
        if (data.hits) {
          layout = createLabelLayout({ ...data.view, zoom: data.view.scale })
          for (const { boxes, value } of data.hits)
            layout.place({ alternatives: [boxes], value, allowOverlap: true, allowClipping: true })
        }
        if (first) {
          if (opaque) overview = data
          resolve({ draw, subscribe, invalidate })
        } else update = requestAnimationFrame(invalidate)
      }
      const view = home(innerWidth, innerHeight)
      worker.postMessage(
        { source, view, ratio: Math.min(devicePixelRatio, 2), obstacles: opaque ? undefined : controls(view, false) },
        transfer,
      )
    },
  )
}
