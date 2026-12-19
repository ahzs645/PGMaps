import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { pixels, type Shape, type Surface } from './grid'
import { pixelsFor } from './themes'
import type { Terrain } from './terrain'
import { fmt } from './Results'

/** Three orthographic reliefs, on the same Albers grid and with the same vertical scale.
 * Draw back to front along the grid diagonal. Never synthesize points beneath a surface. */
export function SurfaceStack({
  s,
  shape,
  t,
  open,
}: {
  s: Surface
  shape: Shape
  t: Terrain
  open: (mode: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    const z = s.ground
    if (!ctx || !z || !t) return
    ctx.clearRect(0, 0, 1600, 1500)
    const mask = new Uint8Array(z.length)
    let low = Infinity,
      high = -Infinity,
      canopyMax = 0
    for (const poly of shape)
      pixels(poly, s, (i) => {
        if (!Number.isFinite(z[i])) return
        mask[i] = 1
        low = Math.min(low, z[i])
        high = Math.max(high, z[i] + (s.canopy[i] || 0))
        canopyMax = Math.max(canopyMax, s.canopy[i] || 0)
      })
    const scale = 1320 / (s.width + s.height)
    const scaleZ = Math.min(152 / Math.max(high - low, canopyMax, 1), scale * 3)
    for (const [row, mode] of ['dsm', 'chm', 'dem'].entries()) {
      const data = pixelsFor(s, t, mode)
      const base = 435
      const image = ctx.createImageData(1600, 490)
      const rgba = image.data
      const stride = Math.max(1, Math.ceil(Math.max(s.width, s.height) / 600))
      const depth = Math.ceil(stride * scale)
      const startX = 800 + ((s.height - s.width) * scale) / 2
      for (let y = 0; y < s.height; y += stride)
        for (let x = 0; x < s.width; x += stride) {
          const i = y * s.width + x
          if (!mask[i] || !data[4 * i + 3]) continue
          const value = mode === 'chm' ? s.canopy[i] : z[i] - low + (mode === 'dsm' ? s.canopy[i] : 0)
          if (!Number.isFinite(value)) continue
          const u = startX + (x - y) * scale,
            v = base + (x + y) * scale * 0.205 - 270 - value * scaleZ
          const shade = mode === 'dem' ? 1 : 0.78 + (0.25 * t.shade[i]) / 255
          // Batch the samples into one upload per plane. Per-pixel canvas calls can stall software WebGL.
          const left = Math.round(u) - depth,
            top = Math.round(v)
          for (let r = top; r < top + Math.max(2, depth * 0.65); r++)
            for (let col = left; col < left + depth * 2; col++) {
              const k = 4 * (1600 * r + col)
              rgba[k] = data[i * 4] * shade
              rgba[k + 1] = data[i * 4 + 1] * shade
              rgba[k + 2] = data[i * 4 + 2] * shade
              rgba[k + 3] = 255
            }
        }
      ctx.putImageData(image, 0, 490 * row)
      ctx.font = '600 29px system-ui'
      ctx.fillStyle = '#163d36'
      ctx.fillText(['Surface elevation', 'Canopy height', 'Bare earth'][row], 32, base - 362 + 490 * row)
      ctx.font = '24px system-ui'
      ctx.fillStyle = '#506c66'
      ctx.fillText(
        mode === 'chm'
          ? '0 – ' + fmt(canopyMax, 1) + ' m'
          : mode === 'dem'
            ? '1 m contour interval'
            : 'Local relief · ' + fmt(high - low, 1) + ' m',
        32,
        base - 324 + 490 * row,
      )
    }
  }, [s, shape, t])
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-1 bg-[#f4f6f3] p-3 text-[#26473f]">
      <canvas
        ref={canvas}
        width={1600}
        height={1500}
        className="min-h-0 w-full flex-1 object-contain"
        aria-label="Exploded view of the property surface, canopy height and bare earth"
      />
      <p className="text-xs">Same footprint · height exaggerated for comparison</p>
      <div className="flex flex-wrap justify-center gap-1 text-foreground" role="group" aria-label="Open a surface map">
        {['Surface', 'Canopy', 'Ground'].map((title, index) => (
          <Button key={title} variant="outline" size="sm" onClick={() => open(['dsm', 'chm', 'dem'][index])}>
            {title}
          </Button>
        ))}
      </div>
    </div>
  )
}
