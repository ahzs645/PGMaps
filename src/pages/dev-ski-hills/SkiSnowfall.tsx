import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'

/** One flake to this many square pixels of map, and never more than `MOST`. */
const ROOM = 3600
const MOST = 420

/** A soft flake with a cool edge, so it shows on snow as well as on woods. */
function flakePicture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 24
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const paint = ctx.createRadialGradient(12, 12, 0, 12, 12, 12)
    paint.addColorStop(0, 'rgba(255,255,255,1)')
    paint.addColorStop(0.5, 'rgba(255,255,255,0.95)')
    paint.addColorStop(0.72, 'rgba(140,164,196,0.5)')
    paint.addColorStop(1, 'rgba(140,164,196,0)')
    ctx.fillStyle = paint
    ctx.fillRect(0, 0, 24, 24)
  }
  return canvas
}

/**
 * Snow falling over a map, for show: it says nothing of the weather. A picture over the map's own, so the map does not
 * have to draw for it. Hanging still for a reader who asked for less motion.
 */
export function SkiSnowfall() {
  const ref = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const picture = flakePicture()
    // Each flake as a share of the map across and down, and its size: a larger one is nearer and falls faster.
    const flakes = Array.from({ length: MOST }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 3 + Math.random() ** 2 * 8,
      sway: Math.random() * Math.PI * 2,
    }))
    let frame = 0
    let last = 0
    let time = 0
    const draw = () => {
      const { width, height } = canvas
      ctx.clearRect(0, 0, width, height)
      const count = Math.min(MOST, Math.round((width * height) / ROOM))
      for (const { x, y, size, sway } of flakes.slice(0, count)) {
        const across = x * width + Math.sin(time * 0.7 + sway) * size * 1.6
        ctx.globalAlpha = 0.45 + size / 22
        ctx.drawImage(picture, across - size / 2, y * height - size / 2, size, size)
      }
    }
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const seconds = Math.min(0.1, (now - last) / 1000)
      last = now
      time += seconds
      for (const flake of flakes) {
        const fall = ((16 + flake.size * 9) * seconds) / Math.max(1, canvas.height)
        flake.y += fall
        flake.x += fall * 0.22
        if (flake.y > 1.02) [flake.x, flake.y] = [Math.random() * 1.1 - 0.1, -0.02]
        if (flake.x > 1.02) flake.x -= 1.04
      }
      draw()
    }
    const fit = () => {
      canvas.width = canvas.clientWidth
      canvas.height = canvas.clientHeight
      draw()
    }
    // A canvas keeps its own size, so it is told the map's.
    const size = new ResizeObserver(fit)
    size.observe(canvas)
    if (!still) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
    }
  }, [still])
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid="ski-snowfall"
      className="pointer-events-none absolute inset-0 z-[1] size-full"
    />
  )
}
