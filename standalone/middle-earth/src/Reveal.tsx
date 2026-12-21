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
  // Generate the wet edges once. A stable seed also makes comparisons repeatable.
  let seed = 0x1badb002
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const rings = [
    [1.1, 0.08],
    [1.07, 0.12],
    [1.045, 0.18],
    [1.022, 0.3],
    [1, 1],
  ]
  const pools = Array.from({ length: cols * 3 }, (_, i) => {
    const x = ((Math.floor(i / 3) + 0.2 + 0.6 * random()) * w) / cols
    const y = (((i % 3) + 0.2 + 0.6 * random()) * h) / 3
    return { x, y, order: Math.hypot(x / w - 0.5, y / h - 0.5) + 0.25 * random() }
  })
    .sort((a, b) => a.order - b.order)
    .map(({ x, y }, i) => {
      const delay = (900 * i) / (cols * 3) + 180 * random()
      const radius = 0.95 * Math.hypot(w / cols, h / 3) * (0.95 + 0.4 * random())
      const duration = 2300 - delay - 200 * random()
      const blot = new Path2D()
      const waves = [4, 9, 16].map((k, j) => ({
        k: k + Math.floor(3 * random()) - 1,
        a: (0.07 + 0.06 * random()) / 2 ** j,
        phase: 2 * Math.PI * random(),
      }))
      for (let j = 0; j < 84; j++) {
        const angle = (j * Math.PI) / 42
        const r = waves.reduce((r, { k, a, phase }) => r + a * Math.sin(k * angle + phase), 1)
        blot.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
      }
      blot.closePath()
      const drops = Array.from({ length: 5 + Math.floor(random() * 7) }, () => {
        const angle = random() * Math.PI * 2,
          d = radius * (0.35 + 0.55 * random())
        return {
          x: x + d * Math.cos(angle),
          y: y + d * Math.sin(angle),
          size: radius * (0.015 + 0.05 * random()),
          at: random() * 0.45,
        }
      })
      return { x, y, radius, delay, duration, blot, drops }
    })
  ctx.fillStyle = getComputedStyle(veil).color
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'destination-out'
  return (progress: number) => {
    const time = progress * 3350 - 700
    for (const { x, y, delay, duration, blot, radius, drops } of pools) {
      const t = clamp((time - delay) / duration)
      if (!t) continue
      const r = radius * (1 - (1 - t) ** 3)
      for (const [factor, opacity] of rings) {
        ctx.setTransform(r * factor, 0, 0, r * factor, x, y)
        ctx.globalAlpha = opacity
        ctx.fill(blot)
      }
      ctx.resetTransform()
      for (const drop of drops) {
        if (t < drop.at) continue
        ctx.beginPath()
        ctx.arc(drop.x, drop.y, drop.size * clamp((t - drop.at) * 6), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (time > 2300) veil.style.opacity = String(1 - clamp((time - 2300) / 350))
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
