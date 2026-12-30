import type { CityRainFrame } from './rain'
import type { CityWind } from './wind'
import type { Streamlines } from './streamlines'
import type { CityGrid, CityProbe, CityScenario } from './types'
import { CITY_QUAKE_DURATION } from './quake'

export type CityRequest =
  | { grid: CityGrid; mode: 'wind'; direction: number }
  | { grid: CityGrid; mode: 'rain'; rain: number; loss: number }
export type Simulation =
  | { mode: 'wind'; wind: CityWind; paths: Streamlines }
  | { mode: 'rain'; frames: CityRainFrame[] }
  | { mode: 'quake' }

export interface CityFrame {
  scenario: CityScenario
  time: number
  night: boolean
  /** On a light page a day scene stands on a pale backdrop. A night scene stays dark. */
  light?: boolean
  simulation: Simulation
  probe: CityProbe | null
  showField: boolean
}
export const DEFAULT_SCENARIO: CityScenario = {
  mode: 'wind',
  direction: 240,
  speed: 40,
  rain: 70,
  loss: 8,
  bearing: 60,
  strength: 0.8,
}
export function lastTick(mode: CityScenario['mode']) {
  return mode === 'quake' ? CITY_QUAKE_DURATION : 60
}
export function rainIndex(time: number) {
  return Math.max(0, Math.min(60, Math.floor(time)))
}
export function sceneTime(mode: CityScenario['mode'], time: number) {
  return mode === 'rain' ? 'Minute ' + rainIndex(time) + ' of 60' : time.toFixed(1) + ' s'
}
export function describe(s: CityScenario) {
  if (s.mode === 'rain') return 'Rain ' + s.rain + ' mm/h · Loss ' + s.loss + ' mm/h'
  if (s.mode === 'quake') return 'S wave toward ' + s.bearing + '° · ' + Math.round(s.strength * 100) + '% excitation'
  return 'Wind from ' + s.direction + '° · ' + s.speed + ' km/h'
}

export type ViewCommand = 'north' | 'in' | 'out' | 'reset' | 'plan' | 'left' | 'right' | 'up' | 'down'
export interface CityRenderer {
  render: (frame: CityFrame) => void
  resize: (width: number, height: number) => void
  move: (command: ViewCommand, pan?: boolean) => void
  pick: (x: number, y: number) => CityProbe | null
  dispose: () => void
}

// Class limits apply to the original field in physical units. The map, plan and legend share them.
export const WIND_SCALE = [
  [0, '#5586ca'],
  [10, '#35c0da'],
  [25, '#66e8ba'],
  [40, '#ffe78b'],
  [60, '#ff9956'],
  [90, '#ff5260'],
] as const
export const RAIN_SCALE = [
  [1, '#68dee1'],
  [10, '#34b8ff'],
  [25, '#3d83ff'],
  [50, '#6b5af9'],
  [100, '#c55be7'],
  [200, '#fe5793'],
] as const
export function colorFor(value: number, scale: typeof WIND_SCALE | typeof RAIN_SCALE) {
  for (let i = scale.length - 1; i >= 0; i--) if (value >= scale[i][0]) return scale[i][1]
  return null
}
