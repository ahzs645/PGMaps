import { strokes } from './drawing'
import { bucket, type Scene } from './model'

// A row of pixels between two crossings belongs to one tract. Compute the
// crossing pairs once so a new metric only requires a color lookup and fills.
function scan(scene: Scene, w: number, h: number) {
  const sx = (scene.s * w) / scene.width,
    sy = (scene.s * h) / scene.height
  const rows: number[][] = Array.from({ length: h }, () => [])
  return scene.areas.map((area) => {
    const spans: number[] = []
    for (const p of area.rings) {
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const y1 = (p[i + 1] - scene.top) * sy,
          y2 = (p[j + 1] - scene.top) * sy
        const lo = Math.max(0, Math.ceil(Math.min(y1, y2) - 0.5))
        const hi = Math.min(h, Math.ceil(Math.max(y1, y2) - 0.5))
        if (lo >= hi) continue
        const slope = ((p[j] - p[i]) * sx) / (y2 - y1),
          x0 = (p[i] - scene.left) * sx
        for (let y = lo; y < hi; y++) {
          const x = Math.ceil(x0 + slope * (y + 0.5 - y1) - 0.5)
          rows[y].push(Math.min(w, Math.max(0, x)))
        }
      }
    }
    const start = Math.max(0, Math.ceil((area.t - scene.top) * sy - 0.5))
    const end = Math.min(h, Math.ceil((area.b - scene.top) * sy - 0.5))
    for (let y = start; y < end; y++) {
      const row = rows[y]
      if (row.length > 2) row.sort((a, b) => a - b)
      for (let i = 0; i < row.length; i += 2) {
        const a = row[i],
          b = row[i + 1]
        if (a !== b) spans.push(y * w + Math.min(a, b), y * w + Math.max(a, b))
      }
      row.length = 0
    }
    return { values: area.values, spans }
  })
}
function overlay(scene: Scene, w: number, h: number) {
  const plate = document.createElement('canvas')
  plate.width = w
  plate.height = h
  const g = plate.getContext('2d')!
  g.scale(w / scene.width, h / scene.height)
  g.lineJoin = 'round'
  g.save()
  g.scale(scene.s, scene.s)
  g.translate(-scene.left, -scene.top)
  for (const { path, color, width, opacity } of strokes(scene)) {
    g.strokeStyle = color
    g.lineWidth = width / scene.s
    g.globalAlpha = opacity
    g.stroke(new Path2D(path))
  }
  g.restore()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const { name, x, y, big } of scene.labels) {
    g.font = big ? '600 12px Arial' : '500 10px Arial'
    g.strokeStyle = scene.light ? 'rgba(255,255,255,0.9)' : 'rgba(8,15,34,0.56)'
    g.lineWidth = big ? 2.6 : 2
    g.strokeText(name, x, y)
    g.fillStyle = scene.light ? '#162f40' : big ? '#fff' : 'rgba(255,255,255,0.93)'
    g.fillText(name, x, y)
  }
  return plate
}
const pixel = (color: string) =>
  new Uint32Array(Uint8Array.from([0, 2, 4, 6], (i) => parseInt((color.slice(1) + 'ff').slice(i, i + 2), 16)).buffer)[0]

function rasterize(scene: Scene) {
  const ratio = Math.min(2.5, Math.max(1.5, devicePixelRatio), Math.sqrt(8e6 / (scene.width * scene.height)))
  const w = Math.ceil(scene.width * ratio),
    h = Math.ceil(scene.height * ratio)
  return {
    missing: pixel(scene.light ? '#e3e8ee' : '#485261'),
    ramps: scene.metrics.map((m) => m.ramp.map(pixel)),
    w,
    h,
    areas: scan(scene, w, h),
    base: overlay(scene, w, h),
    image: new ImageData(w, h),
  }
}
const cache = new WeakMap<Scene, ReturnType<typeof rasterize>>()
export function paint(scene: Scene, index: number, canvas: HTMLCanvasElement) {
  let layer = cache.get(scene)
  if (!layer) {
    layer = rasterize(scene)
    cache.set(scene, layer)
  }
  const { w, h, image, areas, base, ramps, missing } = layer
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const pixels = new Uint32Array(image.data.buffer)
  pixels.fill(missing)
  for (const { values, spans } of areas) {
    const value = ramps[index][bucket(scene.metrics[index], values[index])] ?? missing
    for (let i = 0; i < spans.length; i += 2) pixels.fill(value, spans[i], spans[i + 1])
  }
  const g = canvas.getContext('2d', { alpha: false })!
  g.putImageData(image, 0, 0)
  g.drawImage(base, 0, 0)
}
