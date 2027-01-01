import type { WebMCPInput } from '@/lib/webmcp'
import { FORECAST_FIELDS, WIND_LEVELS } from '../forecast/types'
import type { Scene, StudioState } from '../studio'
import type { StudioLayers } from '../useStudioLayers'

export const replays = [
  'cyclone',
  'jet',
  'smoke-replay',
  'hurricane',
  'storm',
  'clouds',
  'interior',
  'milton-radar',
  'fraser',
] as const satisfies readonly Scene[]
export type Replay = (typeof replays)[number]

const choice = <const T extends readonly string[]>(options: T) => ({ type: 'string', enum: options }) as const
const range = (minimum: number, maximum: number, multipleOf = 1) => ({
  type: multipleOf === 1 ? 'integer' : 'number',
  minimum,
  maximum,
  multipleOf,
})
const toggle = { type: 'boolean' } as const
const rules = {
  scene: choice(replays),
  frame: { ...range(1, 72), description: 'One-based frame within this replay. Seeking pauses playback.' },
  field: choice(FORECAST_FIELDS),
  wind: choice(['off', 'particles', 'arrows', 'barbs']),
  windLevel: { ...choice(WIND_LEVELS.map(String)), description: '10 m surface wind or a pressure level in hPa.' },
  isobars: toggle,
  ensemble: toggle,
  convergence: toggle,
  waveMotion: toggle,
  surfaceWind: toggle,
  section: choice(['none', 'ew', 'ns', 'level']),
  cutPercent: range(0, 100, 0.25),
  exaggeration: range(1, 6, 0.25),
  thresholdDbz: range(-10, 70),
  minimumTopKm: range(0, 20, 0.25),
  cloudTops: { ...toggle, description: 'Show the paired GOES-16 cloud tops on Milton radar.' },
  humidityThreshold: { ...range(0, 100), description: 'Minimum relative humidity in percent for the interior replay.' },
}
type Key = keyof typeof rules
type Value<R> = R extends { enum: readonly (infer V)[] } ? V : R extends { type: 'boolean' } ? boolean : number
type Parameters = { [K in Key]?: Value<(typeof rules)[K]> }
const weather = ['field', 'wind', 'windLevel', 'isobars'] as const
const section = ['section', 'cutPercent', 'exaggeration'] as const
const withWind = [...section, 'surfaceWind'] as const
export const controls: Record<Replay, readonly Key[]> = {
  cyclone: weather,
  jet: weather,
  'smoke-replay': ['wind', 'windLevel'],
  hurricane: ['ensemble', 'convergence', 'waveMotion'],
  storm: [...withWind, 'thresholdDbz'],
  clouds: [...withWind, 'minimumTopKm'],
  interior: [...withWind, 'humidityThreshold'],
  'milton-radar': [...withWind, 'thresholdDbz', 'cloudTops'],
  fraser: [...section, 'thresholdDbz'],
}

export const schema = (mode: 'read' | 'open' | 'set') => ({
  type: 'object',
  properties: mode === 'read' ? {} : mode === 'open' ? { scene: rules.scene } : rules,
  required: mode === 'read' ? [] : ['scene'],
  minProperties: mode === 'read' ? 0 : mode === 'open' ? 1 : 2,
  additionalProperties: false,
})

/** Check both the declared schema and the options supported by this specific replay. */
export function parameters(input: WebMCPInput, mode: 'read' | 'open' | 'set') {
  const { properties, minProperties } = schema(mode)
  if (!input || typeof input !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(input)))
    throw Error('Expected an options object.')
  const keys = Reflect.ownKeys(input)
  if (keys.length < minProperties) throw Error('Missing replay or adjustment.')
  for (const key of keys) {
    if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(properties, key))
      throw Error('Unknown replay option.')
    const value: unknown = Object.getOwnPropertyDescriptor(input, key)?.value
    const rule = rules[key as Key]
    const valid =
      'enum' in rule
        ? rule.enum.some((item) => item === value)
        : 'minimum' in rule
          ? typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= rule.minimum &&
            value <= rule.maximum &&
            value % rule.multipleOf === 0
          : typeof value === 'boolean'
    if (!valid) throw Error('Invalid value for ' + key + '.')
  }
  if (mode === 'read') return
  const args = input as Parameters
  const scene = args.scene
  if (!scene || !keys.includes('scene')) throw Error('A built-in replay is required.')
  if (keys.some((key) => key !== 'scene' && key !== 'frame' && !controls[scene].includes(key as Key)))
    throw Error('That option does not apply to this replay.')
  return { ...args, scene }
}

/** Build a small patch only after validating every option. Never copy input into studio state. */
export function adjustment(args: Parameters, state: StudioState, layers: StudioLayers) {
  const patch: Partial<StudioState> = {}
  const { field, wind, windLevel, isobars, ensemble, section, cutPercent, exaggeration, thresholdDbz, minimumTopKm } =
    args
  if (field && !layers.run?.availableFields.includes(field)) throw Error('This field is unavailable.')
  if (windLevel != null) {
    const level = layers.run?.availableLevels.find((item) => String(item) === windLevel)
    if (!level) throw Error('This wind level is unavailable.')
    patch.level = level
  }
  if (field || wind || isobars != null) {
    const next = { ...state.fields }
    if (field) next.scalar = field
    if (wind) next.wind = wind
    if (isobars != null) next.isobars = isobars
    if (
      (next.scalar === 'none' || !next.opacity) &&
      next.wind === 'off' &&
      !next.isobars &&
      !next.centers &&
      state.cams == null
    )
      throw Error('Keep a weather layer visible.')
    patch.fields = next
  }
  if (ensemble != null) patch.ensemble = ensemble
  if (args.convergence != null) patch.convergence = args.convergence
  if (args.waveMotion != null) {
    if (args.waveMotion && !state.hazards.includes('tropical-axes')) throw Error('Enable tropical axes first.')
    patch.waveMotion = args.waveMotion
  }
  if (args.surfaceWind && !layers.volume?.surfaceFlow) throw Error('Wind is unavailable for this 3D replay.')
  if (args.cloudTops && !layers.volume?.companion) throw Error('Paired cloud tops are unavailable for this replay.')
  if (
    args.surfaceWind != null ||
    section ||
    cutPercent != null ||
    exaggeration != null ||
    thresholdDbz != null ||
    minimumTopKm != null ||
    args.cloudTops != null ||
    args.humidityThreshold != null
  ) {
    const next = { ...state.storm }
    if (args.surfaceWind != null) next.wind = args.surfaceWind
    if (section) next.section = section
    if (cutPercent != null) {
      if (next.section === 'none') throw Error('Choose a cross-section before setting its cut.')
      next.cut = cutPercent
    }
    if (exaggeration != null) next.exaggeration = exaggeration
    if (thresholdDbz != null) next.threshold = thresholdDbz
    if (minimumTopKm != null) next.minimumTopKm = minimumTopKm
    if (args.cloudTops != null) next.cloudTops = args.cloudTops
    if (args.humidityThreshold != null) next.humidityThreshold = args.humidityThreshold
    patch.storm = next
  }
  return patch
}
