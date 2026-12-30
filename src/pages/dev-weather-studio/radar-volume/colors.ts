import type { FieldLegend } from '../fields'
import { REFLECTIVITY_STOPS } from '../storm/transfer'
import { RANGE_FOLDED } from './velocity'

function legend(label: string, unit: string, ramp: [number, string][]): FieldLegend {
  const low = ramp[0][0]
  const high = ramp[ramp.length - 1][0]
  const stops = ramp.map(([value, color]) => ({
    value,
    color,
    position: (100 * (value - low)) / (high - low),
  }))
  return {
    label,
    unit,
    stops,
    ticks: stops.filter(({ value }) => value === low || value % 20 === 0),
    gradient:
      'linear-gradient(to right, ' + stops.map(({ color, position }) => color + ' ' + position + '%').join(', ') + ')',
  }
}

// Blue-green versus orange-red, with a dark zero, keeps the sign legible
// for users with red/green colour vision deficiencies. Values are signed
// in the readout. Only the palette saturates beyond ±40 m/s.
const VELOCITY_STOPS: [number, string][] = [
  [-40, '#d3f9ff'],
  [-30, '#69edff'],
  [-20, '#0bcec4'],
  [-10, '#10a576'],
  [-5, '#197669'],
  [0, '#505469'],
  [5, '#a6534a'],
  [10, '#e6533b'],
  [20, '#ff8d43'],
  [30, '#ffcb71'],
  [40, '#fff9cb'],
]
export const radarLegend = legend('Column maximum', 'dBZ', REFLECTIVITY_STOPS)
export const velocityLegend = legend('Radial velocity', 'm/s', VELOCITY_STOPS)

const colours = VELOCITY_STOPS.map(([, hex]) => Number.parseInt(hex.slice(1), 16))
const speedColours = Array.from({ length: 161 }, (_, index) => {
  // The native velocity increment is either 0.5 or 1 m/s.
  const speed = index / 2 - 40
  let high = 1
  while (VELOCITY_STOPS[high][0] < speed) high++
  const start = VELOCITY_STOPS[high - 1][0]
  const t = (speed - start) / (VELOCITY_STOPS[high][0] - start)
  const a = colours[high - 1],
    b = colours[high]
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t)
  return [channel(16), channel(8), channel(0), 255]
})
const folded = [190, 148, 253, 190]

export function velocityColor(code: number) {
  if (code < RANGE_FOLDED) return null
  if (code === RANGE_FOLDED) return folded
  return speedColours[Math.max(0, Math.min(160, Math.round(code / 50) + 80))]
}
