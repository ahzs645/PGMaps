import { clamp, type Tool } from '@/lib/cloudburst/model'
import type { Relief } from './relief'
import { sky } from './cloud'

export type Point = { u: number; v: number }
type Project = (u: number, v: number) => { x: number; y: number }
type Storm = Point & { tool: Tool; start: number; radius: number; strength: number; released?: number; last: Point }

function begin(point: Point, tool: Tool, now: number): Storm {
  return { ...point, tool, start: now, radius: 0.064, strength: 1, last: point }
}

// Distribute streaks through the footprint in terrain coordinates. Each one
// stops at its own projected elevation, then throws a pair of bright droplets.
function shower(ctx: CanvasRenderingContext2D, project: Project, s: Storm, lift: number, time: number, scale: number) {
  const wide = s.tool === 'soak'
  const pouring = s.tool === 'pour'
  const count = wide
    ? Math.round(clamp(scale * 1.5, 380, 1250) * Math.sqrt(s.strength))
    : pouring
      ? 62
      : Math.round(clamp(s.radius * scale * 4.2, 120, 680))
  const centre = project(s.u, s.v)
  const age = time - (s.tool === 'burst' && s.released ? s.released : s.start)
  const start = clamp(age / 220)
  ctx.save()
  ctx.lineCap = 'round'
  for (let layer = 0; layer < 3; layer++) {
    ctx.beginPath()
    for (let i = 1 + layer; i <= count; i += 3) {
      const angle = i * 2.39996
      const d = Math.sqrt((i * 0.754877666) % 1) * s.radius * (pouring ? 0.245 : 0.92)
      const target = wide
        ? project((i * 0.754877666) % 1, (i * 0.569840296) % 1)
        : project(clamp(s.u + Math.cos(angle) * d), clamp(s.v + Math.sin(angle) * d))
      const height = wide ? Math.max(1, target.y - 12) : Math.max(12, lift + 0.74 * (target.y - centre.y))
      // The offset must be independent of the golden angle above, otherwise
      // drops in the same direction fall in synchronised rotating bands.
      const phase = (age * ((wide ? 0.0011 : 0.0024) + layer * 0.00034) + i * 0.41421356) % 1
      if (phase > start) continue
      if (phase < 0.78) {
        const flight = (phase / 0.78) ** (wide ? 1.2 : 2)
        const length = wide ? (5 + (i % 11)) / height : 0.08 + ((i * 0.6823278) % 1) * 0.19
        const y = target.y - height * (1 - flight)
        const x = target.x + (1 - flight) * (wide ? 6 : 2) + (pouring ? Math.sin(flight * 6 + age * 0.004) * 1.5 : 0)
        ctx.moveTo(x, y)
        ctx.lineTo(x + 0.4, y - height * Math.min(flight, length))
      } else {
        // Spray rises only after the droplet has reached the terrain.
        const splash = (phase - 0.78) / 0.22
        const side = i % 2 ? 1 : -1
        const z = 4 * splash * (1 - splash) * (3 + layer * 2)
        ctx.moveTo(target.x + side * 4 * splash, target.y - z)
        ctx.lineTo(target.x + side * (4 * splash + 0.75), target.y - z - 0.55)
        ctx.moveTo(target.x - side * 3 * splash, target.y - z * 0.42)
        ctx.lineTo(target.x - side * (3 * splash + 0.58), target.y - z * 0.42 - 0.3)
      }
    }
    ctx.lineWidth = 0.54 + layer * 0.25
    ctx.strokeStyle = pouring
      ? ['#4c8eb799', '#96cae897', '#e2f7ffdd'][layer]
      : wide
        ? ['#417b9752', '#eaf9ff73', '#ffffffac'][layer]
        : ['#b9d7eb80', '#f1fbff98', '#ffffffcf'][layer]
    ctx.stroke()
  }
  ctx.restore()
}

function intensity(ctx: CanvasRenderingContext2D, centre: { x: number; y: number }, strength: number) {
  const half = Math.min(72, ctx.canvas.clientHeight * 0.22)
  const y = half - (2 * half * (strength - 0.1)) / 2.9
  ctx.save()
  ctx.translate(
    clamp(centre.x, 16, ctx.canvas.clientWidth - 16),
    clamp(centre.y, half + 14, ctx.canvas.clientHeight - half - 14),
  )
  ctx.fillStyle = '#fffdf4f2'
  ctx.shadowColor = '#273a454d'
  ctx.shadowBlur = 8
  ctx.beginPath()
  ctx.roundRect(-10, -half - 10, 20, half * 2 + 20, 10)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.lineCap = 'round'
  ctx.lineWidth = 4
  ctx.strokeStyle = '#d2d5cc'
  ctx.beginPath()
  ctx.moveTo(0, -half)
  ctx.lineTo(0, half)
  ctx.stroke()
  ctx.strokeStyle = '#397883'
  ctx.beginPath()
  ctx.moveTo(0, y)
  ctx.lineTo(0, half)
  ctx.stroke()
  ctx.fillStyle = '#164d58'
  ctx.beginPath()
  ctx.arc(0, y, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// One shared clock for the cloud, its falling rain and the water it deposits.
export function weather() {
  const cloud = sky()
  let hold: Storm | undefined
  let showers: Storm[] = []
  return {
    start(point: Point, tool: Tool, now: number) {
      hold = begin(point, tool, now)
    },
    move(point: Point | undefined, dy: number) {
      if (!hold) return
      if (hold.tool === 'soak') hold.strength = clamp(1 - dy / 85, 0.1, 3)
      else if (point) Object.assign(hold, point)
    },
    stop(cancel = false) {
      if (!cancel && hold) {
        // Start on the first simulation step so even a slow frame catches a tap.
        hold.released = 0
        showers.push(hold)
        showers = showers.slice(-8)
      }
      hold = undefined
    },
    clear() {
      hold = undefined
      showers = []
    },
    get active() {
      return !!hold || !!showers.length
    },
    draw(ctx: CanvasRenderingContext2D, land: Relief, project: Project, scale: number, time: number, steps: number) {
      const { flow, surface } = land
      const spot = surface.material.uniforms.spot.value
      spot.z = 0
      showers = showers.filter((s) => !s.released || time - s.released < (s.tool === 'burst' ? 1400 : 270))
      for (const s of hold ? [...showers, hold] : showers) {
        const { u, v, tool } = s
        const age = time - s.start
        const finalStep = s.released === 0
        if (finalStep && steps) s.released = time
        const burst = tool === 'burst'
        const soak = tool === 'soak'
        if (burst && !s.released) s.radius = 0.065 + 0.16 * clamp(age / 2100)
        const { radius } = s
        const p = project(u, v)
        const raining = !burst || !!s.released
        const elapsed = s.released ? time - s.released : 0
        const fade = burst ? clamp((1400 - elapsed) / 450) : clamp(1 - elapsed / 270)
        const r = clamp(scale * (burst ? radius * 0.93 : 0.114), 28, 215)
        const lift = soak
          ? clamp(scale * 0.15, 56, 144)
          : Math.max(26, Math.min(p.y - r * 0.42, clamp(burst ? r * 0.85 + 48 : scale * 0.154 + 12, 60, 176)))
        if (!soak && (!s.released || (burst && fade > 0.5))) spot.set(u, v, radius)
        ctx.save()
        ctx.globalAlpha = fade
        if (!soak && !s.released) {
          ctx.strokeStyle = '#ffffff9c'
          ctx.lineWidth = 0.9
          ctx.beginPath()
          const marker = clamp(scale * 0.018, 9, 16)
          ctx.ellipse(p.x, p.y, marker, marker * 0.53, 0, 0, Math.PI * 2)
          ctx.stroke()
        }
        if (raining) {
          if (steps && (burst || !s.released || finalStep)) {
            if (soak) flow.soak(0.0018 * steps * s.strength)
            else if (burst) flow.rain(u, v, radius, steps * 0.026)
            else {
              flow.pour(s.last.u, s.last.v, u, v, radius, steps * 0.042)
              s.last = { u, v }
            }
          }
          shower(ctx, project, s, lift, time, scale)
        }
        if (soak) {
          // The broad front stays above the relief, leaving the basins visible.
          ctx.save()
          const width = ctx.canvas.clientWidth
          const extent = Math.min(width, scale * 1.4)
          const size = clamp(extent * 0.21, 78, 210)
          ctx.globalAlpha *= 0.38 + 0.12 * s.strength
          for (let i = 0; i < 6; i++) {
            const drift = Math.sin(time * 0.00035 + i) * size * 0.13
            const x = width / 2 + extent * (i / 5 - 0.5) + drift
            cloud(ctx, x, -size * (0.19 + 0.06 * Math.sin(i * 4)), size, time + 431 * i, 0.85)
          }
          ctx.restore()
          if (!s.released) intensity(ctx, p, s.strength)
        } else {
          ctx.globalAlpha *= 0.86 + 0.14 * clamp(age / 250)
          cloud(
            ctx,
            p.x + elapsed * 0.008,
            p.y - lift,
            r * (1 + 0.1 * (1 - fade)),
            time - s.start,
            burst ? clamp(elapsed / 290) : 0.08,
          )
        }
        ctx.restore()
      }
      // Advance the shared surface once, regardless of the number of clouds.
      if (flow.volume || this.active) for (let i = 0; i < steps; i++) flow.step()
    },
  }
}
