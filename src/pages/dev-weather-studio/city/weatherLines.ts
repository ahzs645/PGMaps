import * as T from 'three'
import { CITY_S_CENTER_TIME, CITY_S_WAVE_SPEED, CITY_S_PULSE_DURATION } from './quake'
import { groundAt } from './grid'
import { type CityFrame, colorFor, WIND_SCALE } from './scenario'
import { drawStreamlines } from './streamlines'
import { HALF } from './surface'
import { CITY_N, CITY_SPAN, type CityGrid, type CitySite } from './types'

const capacity = 12_400
const colors = new Map<string, T.Color>(WIND_SCALE.map(([, color]) => [color, new T.Color(color)]))
const water = new T.Color('#abe3ff')
const sun = new T.Color('#ffde76')
const light = new T.Color('#ffffff')
/** Stable particle positions allow a paused recording to be scrubbed in either direction. */
function hash(n: number) {
  const x = Math.sin(73 * n + 19) * 18321.654
  return x - Math.floor(x)
}

export function cityLines(site: CitySite, grid: CityGrid, datum: number) {
  const geometry = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(T.DynamicDrawUsage)
  const rgba = new T.BufferAttribute(new Float32Array(capacity * 8), 4).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', points)
  geometry.setAttribute('color', rgba)
  const lines = new T.LineSegments(
    geometry,
    new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
  )
  lines.frustumCulled = false
  lines.renderOrder = 2
  function ground(x: number, y: number) {
    return groundAt(site.terrain, x, y) - datum
  }
  let i = 0
  function vertex(x: number, y: number, z: number, c: T.Color, a: number) {
    points.setXYZ(i, x, z, -y)
    rgba.setXYZW(i, c.r, c.g, c.b, a)
    i++
  }
  const drops = Array.from({ length: 8000 }, (_, n) => {
    const u = hash(n * 3),
      v = hash(n * 3 + 1)
    const x = u * CITY_SPAN - HALF,
      y = HALF - v * CITY_SPAN
    const floor = ground(x, y) + grid.buildings[Math.floor(u * CITY_N) + CITY_N * Math.floor(v * CITY_N)]
    return { x, y, floor, start: hash(n * 3 + 2) }
  })
  function update({ simulation, scenario: s, time, night }: CityFrame) {
    i = 0
    if (simulation.mode === 'wind') {
      drawStreamlines(simulation.paths, s.speed, time, (x, y, u, v, f, a) => {
        if (i >= capacity * 2) return
        const color = colors.get(colorFor(s.speed * f, WIND_SCALE) ?? '') ?? water
        const c = a > 0.65 ? light : color
        vertex(x, y, ground(x, y) + 4, c, Math.min(1, 1.5 * a))
        vertex(u, v, ground(u, v) + 4, c, Math.min(1, 1.7 * a))
      })
    } else if (simulation.mode === 'rain') {
      // Visual drops stop at roofs. Their number is independent of the mass balance.
      const count = Math.min(drops.length, Math.ceil(Math.sqrt(s.rain / 250) * drops.length))
      for (let j = 0; j < count; j++) {
        const { x, y, floor, start } = drops[j]
        const h = start + time * (0.33 + 0.02 * (j % 6))
        const z = floor + (1 - (h - Math.floor(h))) * Math.max(60, 260 - floor)
        vertex(x, y, z, water, night ? 0.45 : 0.54)
        vertex(x, y, z + 9 + (j % 8), water, 0)
      }
    } else if (s.strength > 0 && time > 0 && time < CITY_S_CENTER_TIME + CITY_S_PULSE_DURATION + 2) {
      const angle = (s.bearing * Math.PI) / 180
      const dx = Math.sin(angle),
        dy = Math.cos(angle)
      // The bright crest is the first arrival. Follow-on crests show propagation only.
      for (let j = 0; j <= 12; j++) {
        const range = (time - CITY_S_CENTER_TIME - j) * CITY_S_WAVE_SPEED
        if (Math.abs(range) > 720) continue
        for (let r = -720; r < 720; r += 5) {
          const x = range * dx + r * dy,
            y = range * dy - r * dx
          if (Math.max(Math.abs(x), Math.abs(y)) > HALF) continue
          const z = ground(x, y)
          vertex(x, y, z + 1, sun, j === 0 ? 1 : 0.65)
          vertex(x, y, z + (j === 0 ? 65 : 35) * s.strength, sun, 0.02)
          vertex(x, y, z + 4, light, 1)
          vertex(x + dy * 5, y - dx * 5, z + 4, sun, 1)
        }
      }
    }
    geometry.setDrawRange(0, i)
    for (const a of [rgba, points]) {
      a.clearUpdateRanges()
      if (i) {
        a.addUpdateRange(0, i * a.itemSize)
        a.needsUpdate = true
      }
    }
  }
  return {
    lines,
    update,
    dispose() {
      geometry.dispose()
      lines.material.dispose()
    },
  }
}
