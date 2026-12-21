import { asset } from './assets'
import { MapReveal } from '@pgmaps/geo-toolkit/map'
import { useRef } from 'react'
import { clamp } from './model'

// Erase irregular, feathered ink pools from the paper, working out from the centre.
function inkMask(veil: HTMLCanvasElement) {
  const ctx = veil.getContext('2d')!
  const w = (veil.width = innerWidth),
    h = (veil.height = innerHeight)
  const cols = Math.max(3, Math.round((3 * w) / h))
  const pools = Array.from({ length: cols * 3 }, (_, i) => {
    const x = (((i % cols) + 0.25 + 0.5 * Math.random()) * w) / cols
    const y = ((Math.floor(i / cols) + 0.25 + 0.5 * Math.random()) * h) / 3
    return { x, y, phase: i * 2.8, order: Math.hypot(x / w - 0.5, y / h - 0.5) + 0.2 * Math.random() }
  }).sort((a, b) => a.order - b.order)
  return (progress: number) => {
    const elapsed = progress * 3350
    const time = elapsed - 700
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = getComputedStyle(veil).color
    ctx.fillRect(0, 0, w, h)
    if (time >= 0) {
      ctx.globalCompositeOperation = 'destination-out'
      pools.forEach(({ x, y, phase }, i) => {
        const delay = (900 * i) / pools.length
        const t = clamp((time - delay) / (2300 - delay))
        if (t === 0) return
        const radius = Math.hypot(w / cols, h / 3) * t * t * (3 - 2 * t)
        const blot = new Path2D()
        for (let j = 0; j <= 110; j++) {
          const a = (j * Math.PI) / 55
          const r =
            radius * (1 + 0.115 * Math.sin(4 * a + phase) + 0.055 * Math.sin(9 * a) + 0.028 * Math.cos(17 * a + phase))
          blot.lineTo(x + r * Math.cos(a), y + r * Math.sin(a))
        }
        blot.closePath()
        ctx.shadowBlur = 10
        ctx.shadowColor = '#000'
        ctx.fill(blot)
        ctx.shadowBlur = 0
        for (let j = 1; j < 8; j++) {
          const a = phase + 5 * j,
            offset = radius * (1 + 0.08 * j)
          ctx.beginPath()
          ctx.arc(x + Math.cos(a) * offset, y + Math.sin(a) * offset, Math.min(radius * 0.05, j), 0, Math.PI * 2)
          ctx.fill()
        }
      })
      if (time > 2300) veil.style.opacity = String(1 - clamp((time - 2300) / 350))
    }
  }
}

export function Reveal({ ready, done }: { ready: boolean; done: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const paint = useRef<ReturnType<typeof inkMask> | null>(null)
  return (
    <MapReveal
      className="reveal"
      active={ready}
      onComplete={done}
      durationMs={3350}
      reducedDurationMs={500}
      paint={(_, progress) => {
        if (!ref.current) return
        paint.current ??= inkMask(ref.current)
        paint.current(progress)
      }}
    >
      <canvas ref={ref} />
      <h1>
        <img src={asset('/plate.svg')} alt="Map of Middle-earth" />
      </h1>
    </MapReveal>
  )
}
