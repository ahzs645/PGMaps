import { radarLegend, velocityLegend } from './colors'
import type { Product, StationScan } from './level3'

export const products = {
  N0C: [
    'Correlation coefficient',
    'Values near 1 indicate more uniform scatterers. Lower values have many possible causes.',
  ],
  N0X: ['Differential reflectivity', 'Positive dB values suggest targets wider than they are tall.'],
  N0K: ['Specific differential phase', 'Phase change per kilometre can help distinguish heavy rain.'],
  N0H: ['Hydrometeor class', 'The radar classifies each gate. Mixed precipitation and clutter can cause errors.'],
  N0S: [
    'Storm-relative velocity',
    'The radar removes estimated storm motion. Readouts show the product’s speed classes in knots.',
  ],
  N0B: ['Base reflectivity', 'One low tilt can miss strong echoes aloft that appear in the column maximum.'],
  N0G: ['Radial velocity', 'Motion along the beam. Negative is toward the radar. Velocity can wrap.'],
} satisfies Record<Product, [string, string]>

/** NWS product 165 classes, excluding overlaid no-data and folding flags. */
export const classes: Record<number, [string, string]> = {
  10: ['Biological', '#9e9566'],
  20: ['Clutter', '#957369'],
  30: ['Ice crystals', '#ccedff'],
  40: ['Dry snow', '#72b8ff'],
  50: ['Wet snow', '#5771ef'],
  60: ['Rain', '#4bd291'],
  70: ['Heavy rain', '#158769'],
  80: ['Big drops', '#f3e169'],
  90: ['Graupel', '#f6a453'],
  100: ['Rain and hail', '#ff6458'],
  110: ['Large hail', '#e84891'],
  120: ['Giant hail', '#ffacf2'],
  140: ['Unknown', '#727986'],
}
const units: Record<Product, string> = {
  N0C: '',
  N0X: 'dB',
  N0K: '°/km',
  N0H: '',
  N0S: 'kt class',
  N0B: 'dBZ',
  N0G: 'm/s',
}
const dual = {
  N0C: [0.2, 0.7, 0.9, 0.97, 1],
  N0X: [-4, 0, 1, 3, 8],
  N0K: [-2, 0, 1, 3, 10],
}
const colors = ['#5265ce', '#53c9ed', '#4ee4ae', '#f5cd51', '#ff5a56']

/** Piecewise physical scale with denser ticks around the useful range. */
function ramp(product: Product) {
  if (product === 'N0H') return []
  if (product === 'N0B') return radarLegend.stops
  if (product === 'N0G' || product === 'N0S')
    return velocityLegend.stops.map((stop) => ({
      ...stop,
      value: product === 'N0S' ? (stop.value * 3600) / 1852 : stop.value,
    }))
  return dual[product].map((value, i) => ({ value, color: colors[i], position: i * 25 }))
}

export function stationScale({ product, values }: StationScan) {
  const stops = ramp(product)
  const rgba = new Uint8ClampedArray(256 * 4)
  const labels = new Array<string>(256).fill('No data')
  const precision = product === 'N0C' ? 3 : product === 'N0K' || product === 'N0X' ? 2 : 1
  for (let code = 0; code < 256; code++) {
    const value = values[code]
    if (code === (product === 'N0H' ? 150 : product === 'N0S' ? 15 : 1)) {
      rgba.set([190, 148, 253, 255], 4 * code)
      labels[code] = 'Range folded'
    } else if (product === 'N0H' && classes[code]) {
      const [name, color] = classes[code]
      labels[code] = name
      for (let c = 0; c < 3; c++) rgba[4 * code + c] = parseInt(color.slice(1 + 2 * c, 3 + 2 * c), 16)
      rgba[4 * code + 3] = 255
    } else if (Number.isFinite(value) && stops.length) {
      labels[code] = (Number(value.toFixed(precision)) + ' ' + units[product]).trim()
      let right = 1
      while (right < stops.length - 1 && value > stops[right].value) right++
      const a = stops[right - 1],
        b = stops[right]
      const t = Math.min(1, Math.max(0, (value - a.value) / (b.value - a.value)))
      for (let c = 0; c < 3; c++) {
        const channel = (hex: string) => parseInt(hex.slice(1 + 2 * c, 3 + 2 * c), 16)
        rgba[4 * code + c] = channel(a.color) * (1 - t) + channel(b.color) * t
      }
      rgba[4 * code + 3] = 255
    }
  }
  if (product === 'N0S') {
    // The 14 velocity thresholds can differ by station. Show the reported
    // labels at the centres of discrete bins, never a continuous velocity.
    const bands = []
    for (let i = 1; i <= 14; i++) {
      const color = rgba.subarray(4 * i, 4 * i + 3).join(' ')
      bands.push('rgb(' + color + ') ' + (100 * (i - 1)) / 14 + '% ' + (100 * i) / 14 + '%')
    }
    const gradient = 'linear-gradient(to right,' + bands.join(',') + ')'
    const ticks = [1, 4, 8, 11, 14].map((i) => ({ value: values[i], position: (100 * (i - 0.5)) / 14 }))
    return { rgba, labels, gradient, ticks, unit: units[product] }
  }
  const gradient = stops.length
    ? 'linear-gradient(to right,' + stops.map(({ color, position }) => color + ' ' + position + '%').join(',') + ')'
    : ''
  const ticks = product === 'N0B' ? radarLegend.ticks : stops.filter((stop) => stop.position % 25 === 0)
  return { rgba, labels, gradient, ticks, unit: units[product] }
}

/** North-up, radar-centred plan position indicator. The same measured beam
 * and range gate drive both the pixel and the probe, with no interpolation.
 */
export function stationGate(scan: StationScan, east: number, north: number) {
  const azimuth = ((Math.atan2(east, north) * 1800) / Math.PI + 3600) % 3600
  const row = scan.rows[Math.floor(azimuth)]
  const bin = Math.floor(Math.hypot(east, north) * (scan.product === 'N0S' ? 1 : 4)) - scan.first
  return row < 0 || bin < 0 || bin >= scan.count ? 0 : scan.data[row + bin]
}

export function stationPixels(scan: StationScan, radius: number, size: number) {
  const scale = stationScale(scan)
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const east = ((((i % size) + 0.5) / size) * 2 - 1) * radius
    const north = (1 - ((Math.floor(i / size) + 0.5) / size) * 2) * radius
    if (east * east + north * north > radius * radius) continue
    const code = stationGate(scan, east, north)
    for (let c = 0; c < 4; c++) pixels[4 * i + c] = scale.rgba[4 * code + c]
  }
  return { ...scale, pixels, scan }
}
