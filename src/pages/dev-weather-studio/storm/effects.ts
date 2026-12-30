import type { RadarVolume } from '../radar-volume/types'
import { clipping, inFront, project, type Projection } from './projection'
import { type StormSettings, type Vec3 } from './types'
import { radarCode } from './volume'

export const RAIN_MIN = 24
export const LIGHTNING_MIN = 44

/** Deterministic display effects. Never mix these paths with probe, section or summary data. */
export function stormEffects(volume: RadarVolume, threshold: number) {
  const { width, height, depth, data } = volume
  const sources: Vec3[] = []
  let peak = radarCode(Math.max(LIGHTNING_MIN, threshold))
  let bolt: Vec3 | undefined
  let seed = 1879
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const cut = radarCode(Math.max(RAIN_MIN, threshold))
  const wet: number[] = []
  for (let i = 0; i < width * height; i++) {
    const x = ((i % width) + 0.5) / width
    const y = (Math.floor(i / width) + 0.5) / height
    let column = 0
    for (let z = 0; z < depth; z++) {
      const code = data[i + z * width * height]
      if (code >= peak) {
        peak = code
        bolt = [x, y, (z + 0.5) / depth]
      }
      if (z < depth * 0.4) column = Math.max(column, code)
    }
    if (column >= cut) wet.push(i)
  }
  // A uniform sample of qualifying columns keeps dense storms from exhausting
  // the particle budget in the first rows of the grid.
  const count = Math.round(5200 * Math.sqrt(wet.length / (width * height)))
  for (let n = 0; n < count; n++) {
    const i = wet[Math.floor(random() * wet.length)]
    sources.push([((i % width) + random()) / width, (Math.floor(i / width) + random()) / height, random()])
  }

  return (ctx: CanvasRenderingContext2D, p: Projection, settings: StormSettings, time: number, light = false) => {
    const { min, max } = clipping(volume, settings, p)
    const visible = (x: number, y: number, z: number) =>
      x >= min[0] && y >= min[1] && x <= max[0] && y <= max[1] && z <= max[2]
    const rain = settings.rain && sources.length > 0
    const lightning = settings.lightning && bolt && visible(...bolt)
    if (!rain && !lightning) return false
    ctx.save()
    if (rain) {
      ctx.beginPath()
      for (const [x, y, delay] of sources) {
        const z = 0.3 - ((time / 2200 + delay) % 1) * 0.3
        if (!visible(x, y, z)) continue
        const a = project(p, x, y, z),
          b = project(p, x, y, Math.max(0, z - 0.017))
        if (!inFront(p, a) || !inFront(p, b)) continue
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
      }
      ctx.lineWidth = 0.9
      ctx.strokeStyle = light ? '#1f5f8a80' : '#b6e9ff65'
      ctx.stroke()
    }
    if (lightning && bolt) {
      const [x, y, z] = bolt
      const alpha = Math.max(0, Math.cos(((time % 4200) / 4200) * Math.PI * 2)) ** 6
      const startZ = Math.min(max[2], Math.max(0.33, z))
      const start = project(p, x, y, startZ)
      ctx.beginPath()
      ctx.moveTo(start.x, start.y)
      let previous = start
      for (let k = 1; k <= 21; k++) {
        const a = project(p, x + 0.012 * Math.sin(14.4 * k), y + 0.015 * Math.sin(22.2 * k), startZ * (1 - k / 21))
        if (inFront(p, a) && inFront(p, previous)) ctx.lineTo(a.x, a.y)
        else if (inFront(p, a)) ctx.moveTo(a.x, a.y)
        previous = a
      }
      ctx.globalAlpha = 0.15 + 0.85 * alpha
      ctx.lineWidth = 1.8
      ctx.strokeStyle = light ? '#5b3fd6' : '#f1f7ff'
      ctx.shadowColor = light ? '#ffffff' : '#7eafff'
      ctx.shadowBlur = 8
      ctx.stroke()
    }
    ctx.restore()
    return true
  }
}
