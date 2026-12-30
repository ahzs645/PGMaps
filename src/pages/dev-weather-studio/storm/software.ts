import { groundHit } from './terrainSurface'
import { clipping } from './projection'
import { humidityCode } from './humidity'
import { HEIGHT_PALETTE, HUMIDITY_PALETTE, PALETTE, pairedSurface, surfaceLight } from './transfer'
import { isEstimated, radarCode } from './volume'
import type { RenderInput } from './webgl'

/** A lower-resolution, nearest-cell ray marcher for browsers without WebGL2. */
export function drawSoftware(canvas: HTMLCanvasElement, input: RenderInput) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const { projection: p, settings, volume, gridKm, image } = input
  const { width, height } = canvas
  const output = ctx.createImageData(width, height)
  const [ox, oy, oz] = p.eye.map((n, i) => n / p.size[i])
  const { min, max } = clipping(volume, settings, p)
  const moisture = !!volume.atmosphere
  const colors = moisture ? HUMIDITY_PALETTE : PALETTE
  const cut = moisture ? humidityCode(settings.humidityThreshold) : radarCode(settings.threshold)
  const paired = settings.cloudTops && pairedSurface(volume)
  const clouds = settings.style === 'cloud'
  const { satellite } = volume
  const light = satellite ? surfaceLight(satellite, volume.width) : null
  const cover = clouds && isEstimated(volume) ? volume.estimate.cloud : null
  const opacity = new Float32Array(256)
  const vapor = new Float32Array(256)
  const steps = input.interactive ? 44 : 96
  for (let i = cut; i < 256; i++) {
    const strength = Math.min(1, (i - Math.min(cut, radarCode(20)) + 3) / 64)
    const amount = moisture ? 4 + 26 * Math.min(1, (i - cut + 2) / (204 - cut)) : 0.47 + 34 * strength ** 3
    opacity[i] = 1 - Math.exp((-amount * settings.density) / (steps * 100))
  }
  if (cover) {
    for (let i = 1; i < 256; i++) vapor[i] = 1 - Math.exp((-13 * (i / 255) ** 2 * settings.density) / (steps * 100))
  }
  let map
  if (image) {
    ctx.drawImage(image, 0, 0, width, height)
    map = ctx.getImageData(0, 0, width, height).data
  }
  for (let row = 0; row < height; row++) {
    const dy = (p.cy - ((row + 0.5) * p.height) / height) / p.focus
    for (let col = 0; col < width; col++) {
      const dx = (((col + 0.5) * p.width) / width - p.cx) / p.focus
      const ray = (axis: number) => (p.forward[axis] + p.right[axis] * dx + p.up[axis] * dy) / p.size[axis] || 1e-9
      const rx = ray(0),
        ry = ray(1),
        rz = ray(2)
      const tx0 = (min[0] - ox) / rx,
        tx1 = (max[0] - ox) / rx
      const ty0 = (min[1] - oy) / ry,
        ty1 = (max[1] - oy) / ry
      const tz0 = (min[2] - oz) / rz,
        tz1 = (max[2] - oz) / rz
      const near = Math.max(0, Math.min(tx0, tx1), Math.min(ty0, ty1), Math.min(tz0, tz1))
      const floorAt = input.terrain ? groundHit(input.terrain, ox, oy, oz, rx, ry, rz) : rz < 0 ? -oz / rz : Infinity
      const far = Math.min(floorAt, Math.max(tx0, tx1), Math.max(ty0, ty1), Math.max(tz0, tz1))
      const floorX = ox + floorAt * rx,
        floorY = oy + floorAt * ry
      let red = input.light ? 178 : 8,
        green = input.light ? 207 : 19,
        blue = input.light ? 231 : 33
      if (p.flightMix > 0 && !input.light) {
        const fog = 1 - Math.min(1, Math.abs(rz) * p.size[2] * 2)
        red += (12 + 118 * fog) * p.flightMix
        green += (28 + 132 * fog) * p.flightMix
        blue += (41 + 138 * fog) * p.flightMix
      }
      if (floorAt >= 0 && floorX >= 0 && floorX < 1 && floorY > 0 && floorY <= 1) {
        const i = 4 * (Math.floor(floorX * width) + Math.floor((1 - floorY) * height) * width)
        const grid =
          settings.grid &&
          ((floorX * p.size[0]) % gridKm < gridKm * 0.02 || (floorY * p.size[1]) % gridKm < gridKm * 0.02)
        const shade = input.light ? 0.9 : 0.58
        red = (map ? map[i] * shade : input.light ? 214 : 27) + (grid ? (input.light ? -38 : 18) : 0)
        green = (map ? map[i + 1] * shade : input.light ? 220 : 51) + (grid ? (input.light ? -33 : 36) : 0)
        blue = (map ? map[i + 2] * shade : input.light ? 214 : 69) + (grid ? (input.light ? -28 : 44) : 0)
      }
      if (near < far) {
        const step = 1 / (steps * Math.sqrt(rx * rx + ry * ry + rz * rz))
        for (let t = far - Math.min(step, far - near) * 0.5; t >= near; t -= step) {
          const x = Math.floor((ox + t * rx) * volume.width)
          const y = Math.floor((oy + t * ry) * volume.height)
          const z = oz + t * rz
          const i = x + volume.width * (y + volume.height * Math.floor(z * volume.depth))
          if (satellite) {
            if (!satellite.cloud[i]) continue
            const km = satellite.heights[i % satellite.heights.length]
            if (!(km >= settings.minimumTopKm)) continue
            const alpha =
              1 - Math.exp((((-(satellite.cloud[i] / 255) * 2.9 * volume.depth) / steps) * settings.density) / 100)
            const color = 4 * Math.round((km / 20) * 255)
            const white = settings.satelliteStyle === 'white'
            const sun = light![i % satellite.heights.length]
            const shade = 0.87 + 0.17 * sun
            const h = Math.sqrt(km / 20)
            red += alpha * ((white ? (107 + 148 * h) * (0.41 + 0.72 * sun) : HEIGHT_PALETTE[color] * shade) - red)
            green +=
              alpha * ((white ? (138 + 114 * h) * (0.49 + 0.62 * sun) : HEIGHT_PALETTE[color + 1] * shade) - green)
            blue += alpha * ((white ? (179 + 66 * h) * (0.63 + 0.43 * sun) : HEIGHT_PALETTE[color + 2] * shade) - blue)
            continue
          }
          if (paired && paired[i]) {
            const a = 1 - Math.exp((-0.34 * (paired[i] / 255) * volume.depth * settings.density) / (steps * 100))
            red += a * (124 + z * 118 - red)
            green += a * (204 + z * 48 - green)
            blue += a * (250 + z * 5 - blue)
          }
          const code = volume.data[i]
          const alpha = Math.max(opacity[code], cover ? vapor[cover[i]] : 0)
          if (!alpha) continue
          red += alpha * ((clouds ? 80 + z * 172 : colors[code * 4]) - red)
          green += alpha * ((clouds ? 103 + z * 152 : colors[code * 4 + 1]) - green)
          blue += alpha * ((clouds ? 141 + z * 114 : colors[code * 4 + 2]) - blue)
        }
      }
      const offset = (col + row * width) * 4
      output.data[offset] = red
      output.data[offset + 1] = green
      output.data[offset + 2] = blue
      output.data[offset + 3] = 255
    }
  }
  ctx.putImageData(output, 0, 0)
}
