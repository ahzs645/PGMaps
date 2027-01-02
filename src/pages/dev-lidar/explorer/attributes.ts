import { numericDomain, resolveContinuousScale, spatialCategorySlots } from '@pgmaps/geo-toolkit/scales'
import { NO_TREES, type Cloud, type Segmentation } from './cloud'

export const RAMPS = {
  Forest: ['#405ac0', '#169dd0', '#23c7ab', '#96da69', '#f9e364', '#ff8e4b'],
  Viridis: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
  Plasma: ['#0d0887', '#6a00a8', '#b12a90', '#e16462', '#fca636', '#f0f921'],
  Inferno: ['#231242', '#6a176e', '#bb3754', '#f37819', '#f6d746', '#fcffa4'],
  Spectral: ['#5e4fa2', '#3288bd', '#66c2a5', '#ffffbf', '#fdae61', '#f46d43', '#9e0142'],
  'Yellow-green': ['#ffffe5', '#d9f0a3', '#addd8e', '#78c679', '#31a354', '#006837'],
  Rainbow: ['#762a83', '#4169e1', '#27c4e0', '#35bb71', '#f7e558', '#f78a30', '#cd3333'],
  Turbo: ['#30123b', '#4663d8', '#28bceb', '#32f298', '#a3fc3c', '#faba39', '#ee5a11', '#af1601', '#7a0403'],
  Ice: ['#203070', '#286db3', '#61bbc7', '#effffe'],
  Greys: ['#32383d', '#f8fafc'],
} as const
export type Ramp = keyof typeof RAMPS
export type Range = [number, number]
export type Attribute =
  | 'height'
  | 'east'
  | 'north'
  | 'rgb'
  | 'intensity'
  | 'class'
  | 'return'
  | 'returns'
  | 'elevation'
  | 'instance'
  | 'semantic'
  | 'species'
  | 'probability'
  | 'score'
  | 'agreement'
  | 'gps'
  | 'scan'
  | 'nearIR'
  | 'sourceId'
  | 'userData'
  | 'flags'
  | 'colorId'
  /** One of the other fields of a file, by its place in `cloud.extras`. */
  | `extra:${number}`
export const ATTRIBUTE_LABELS: Record<Attribute, string> = {
  height: 'Height above ground',
  east: 'Local easting',
  north: 'Local northing',
  rgb: 'True colour (RGB)',
  intensity: 'Intensity',
  class: 'LAS classification',
  return: 'Return number',
  returns: 'Returns in pulse',
  elevation: 'Source elevation',
  instance: 'Tree segments',
  semantic: 'Predicted classes',
  species: 'Predicted species ID',
  probability: 'Species probability',
  score: 'Segment score',
  agreement: 'Assignment status',
  gps: 'GPS time',
  scan: 'Scan angle',
  nearIR: 'Near infrared',
  sourceId: 'Point source ID',
  userData: 'User data',
  flags: 'Classification flags',
  colorId: 'Display colour groups',
}
export const extraField = (cloud: Cloud, key: Attribute) =>
  key.startsWith('extra:') ? cloud.extras?.[Number(key.slice(6))] : undefined
/** Scan angles whose unit is known. */
export const scanInDegrees = (cloud: Cloud) => (cloud.local ? !cloud.local.rawScanAngle : !!cloud.scanDegrees)
export function attributeLabel(cloud: Cloud, key: Attribute) {
  if (key === 'height' && cloud.local && !cloud.local.normalized) return 'Z above minimum'
  if (key === 'scan' && !scanInDegrees(cloud)) return 'Scan angle (raw)'
  return extraField(cloud, key)?.name ?? ATTRIBUTE_LABELS[key]
}

export type Channel = {
  key: Attribute
  label: string
  unit: string
  values: ArrayLike<number>
  domain: Range
  categoryColor?: (id: number) => string
  categories?: { id: number; name: string; color: string }[]
}

const DISTINCT = [
  '#3ddab0',
  '#ffbe55',
  '#76abff',
  '#f78799',
  '#c292ff',
  '#7fdf78',
  '#48d8f3',
  '#f8974c',
  '#e6d56b',
  '#7391db',
  '#cbea8c',
  '#ea8acf',
  '#0eb8ac',
  '#ffa7ae',
  '#bdceff',
  '#f3a352',
  '#70c7d9',
  '#da8a57',
  '#8bdcbb',
  '#dcc1fa',
]
export const MISSING = '#94a3b8'
export function categoricalColor(id: number) {
  if (!(id >= 0)) return MISSING
  return DISTINCT[(id * 7 + Math.floor(id / 20) * 3) % DISTINCT.length]
}

// Index by the recorded species ID. Ranking the IDs present in one model or flight
// changed the colour of every subsequent ID when a prediction was absent. These
// swatches separate co-occurring survey IDs under simulated colour vision loss
// and contrast with the dark scene. Numeric labels remain authoritative.
const SPECIES_COLORS = [
  '#b4fce4',
  '#f018cc',
  '#fc2400',
  '#cce4fc',
  '#c000fc',
  '#d8fc78',
  '#fc6084',
  '#b454f0',
  '#60e448',
  '#788400',
  '#cc9c54',
  '#b4b478',
  '#fc9cd8',
  '#fcfccc',
  '#18fc9c',
  '#1890d8',
  '#cc483c',
  '#fc9c0c',
  '#ccd878',
  '#606cb4',
  '#0cccd8',
  '#fce400',
  '#b49c30',
  '#6c8460',
  '#9c6084',
  '#3ca884',
  '#ccb4fc',
  '#84cca8',
  '#cc84fc',
  '#9078a8',
  '#c05454',
  '#84b4a8',
]

// Use the complete observation set, even after a clip, section or model filter.
// The weak key lets a detached user file release its geometry and display mapping.
const slotsForModel = new WeakMap<Segmentation, ReadonlyMap<number, number>>()
function segmentColors(cloud: Cloud, model: Segmentation) {
  let mapping = slotsForModel.get(model)
  return (id: number) => {
    if (id < 0) return MISSING
    if (!mapping) {
      mapping = spatialCategorySlots(cloud.xy ?? cloud.positions, model.instance, DISTINCT.length, cloud.xy ? 2 : 3)
      slotsForModel.set(model, mapping)
    }
    const slot = mapping.get(id)
    return slot === undefined ? MISSING : DISTINCT[slot]
  }
}

export function availableAttributes(cloud: Cloud, model: Segmentation): Attribute[] {
  const keys: Attribute[] = ['height']
  if (model.id !== NO_TREES || cloud.local?.segments) keys.push('instance')
  if (cloud.gpsTime) keys.push('gps')
  if (cloud.scanAngle) keys.push('scan')
  if (cloud.infrared) keys.push('nearIR')
  if (cloud.pointSource) keys.push('sourceId')
  if (model.colorId) keys.push('colorId')
  if (cloud.classificationFlags) keys.push('flags')
  if (cloud.userData) keys.push('userData')
  if (cloud.rgb) keys.push('rgb')
  if (model.semantic) keys.push('semantic')
  if (model.species) keys.push('species')
  if (model.probability) keys.push('probability')
  if (model.score) keys.push('score')
  if (cloud.models.length >= 2 && (model === cloud.models[0] || model === cloud.models[1])) keys.push('agreement')
  if (cloud.intensity) keys.push('intensity')
  if (cloud.classification) keys.push('class')
  if (cloud.returnNumber) keys.push('return')
  if (cloud.numberOfReturns) keys.push('returns')
  if (cloud.elevation) keys.push('elevation')
  cloud.extras?.forEach((_, i) => keys.push(`extra:${i}`))
  return [...keys, 'east', 'north']
}

function namesForField(key: Attribute, cloud: Cloud, model: Segmentation) {
  switch (key) {
    case 'class':
      return [
        'Created',
        'Unclassified',
        'Ground',
        'Low vegetation',
        'Medium vegetation',
        'High vegetation',
        'Building',
        'Low noise',
        'Reserved',
        'Water',
        'Rail',
        'Road',
        'Reserved',
        'Wire guard',
        'Wire conductor',
        'Tower',
        'Connector',
        'Bridge deck',
        'High noise',
      ]
    case 'semantic':
      return model.classes
    case 'agreement':
      return ['Neither', cloud.models[0].label + ' only', cloud.models[1].label + ' only', 'Both']
  }
}

/** A field with a handful of whole numbers holds labels, and two labels close in number are not alike. */
function fewCodes(values: ArrayLike<number>) {
  const found = new Set<number>()
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isNaN(v) || found.has(v)) continue
    if (!Number.isInteger(v) || found.size === 20) return null
    found.add(v)
  }
  return found.size ? found : null
}

export function channelFor(cloud: Cloud, model: Segmentation, key: Attribute): Channel {
  const n = cloud.ids.length
  const coord = (k: number) =>
    cloud.xy && k < 2
      ? Float64Array.from({ length: n }, (_, i) => cloud.xy![i * 2 + k])
      : Float32Array.from({ length: n }, (_, i) => cloud.positions[i * 3 + k])
  const vals = () => {
    switch (key) {
      case 'rgb':
        return new Float32Array()
      case 'height':
        return coord(2)
      case 'east':
        return coord(0)
      case 'north':
        return coord(1)
      case 'gps':
        return cloud.gpsTime
      case 'scan':
        return cloud.scanAngle
      case 'nearIR':
        return cloud.infrared
      case 'flags':
        return cloud.classificationFlags
      case 'colorId':
        return model.colorId
      case 'userData':
        return cloud.userData
      case 'sourceId':
        return cloud.pointSource
      case 'intensity':
        return cloud.intensity
      case 'class':
        return cloud.classification
      case 'return':
        return cloud.returnNumber
      case 'returns':
        return cloud.numberOfReturns
      case 'elevation':
        return cloud.elevation
      case 'instance':
        return model.instance
      case 'semantic':
        return model.semantic
      case 'species':
        return model.species && Int16Array.from(model.species, (x) => (x === 255 ? -1 : x))
      case 'probability':
        return model.probability
      case 'score':
        return model.score
      case 'agreement':
        return Uint8Array.from(
          cloud.models[0].instance,
          (v, i) => Number(v >= 0) + 2 * Number(cloud.models[1].instance[i] >= 0),
        )
      default:
        return extraField(cloud, key)?.values
    }
  }
  const values = vals()
  if (!values || (key === 'rgb' && !cloud.rgb)) throw Error('This attribute is unavailable for the selected plot')
  const names = namesForField(key, cloud, model)
  const codes = key.startsWith('extra:') && fewCodes(values)
  const categories =
    names || codes || key === 'species' || key === 'flags' || (key === 'colorId' && new Set(values).size <= 64)
      ? Array.from(codes || new Set(values))
          .sort((a, b) => a - b)
          .map((id, i) => ({
            id,
            name:
              names?.[id] ??
              (codes
                ? 'Value ' + id
                : id < 0 || (id === 255 && key === 'semantic')
                  ? 'Unknown'
                  : key === 'colorId' && id === 0
                    ? 'Unassigned'
                    : key === 'flags'
                      ? 'Flags ' + id
                      : 'ID ' + id),
            color:
              (id < 0 && !codes) || (id === 0 && key === 'colorId') || (id === 255 && key === 'semantic')
                ? MISSING
                : key === 'species'
                  ? SPECIES_COLORS[id % SPECIES_COLORS.length]
                  : key === 'colorId'
                    ? categoricalColor(id)
                    : key === 'agreement'
                      ? ['#728299', '#e87f51', '#62caf4', '#68dfa6'][id]
                      : key === 'class' || key === 'semantic'
                        ? (['#91a5bd', '#e3b980', '#43d59a', '#9dda58', '#49bee1'][id] ?? categoricalColor(i))
                        : categoricalColor(i),
          }))
      : undefined
  const domain: Range =
    key === 'probability'
      ? [0, 1]
      : key === 'score'
        ? [0, Math.max(1, numericDomain(values)?.[1] ?? 1)]
        : (numericDomain(values) ?? [0, 1])
  return {
    key,
    label: attributeLabel(cloud, key),
    unit: ['height', 'east', 'north', 'elevation'].includes(key)
      ? 'm'
      : key === 'gps'
        ? 's'
        : key === 'scan' && scanInDegrees(cloud)
          ? '°'
          : '',
    values,
    domain,
    categoryColor: key === 'instance' ? segmentColors(cloud, model) : undefined,
    categories,
  }
}

export function valueText(channel: Channel, i: number, cloud: Cloud) {
  if (channel.key === 'rgb') return Array.from(cloud.rgb!.subarray(i * 3, i * 3 + 3)).join(' · ')
  const v = channel.values[i]
  if (!Number.isFinite(v)) return 'Unavailable'
  if (channel.key === 'instance') return v < 0 ? 'Unassigned' : '#' + v
  return (
    channel.categories?.find((c) => c.id === v)?.name ??
    v.toLocaleString('en-CA', { maximumFractionDigits: 3 }) + (channel.unit ? ' ' + channel.unit : '')
  )
}

export const continuous = (channel: Channel) =>
  !channel.categories && channel.key !== 'instance' && channel.key !== 'colorId' && channel.key !== 'rgb'
export const resolveRamp = (domain: Range, ramp: Ramp, reverse = false) =>
  resolveContinuousScale({ domain, colors: RAMPS[ramp], reverse, missingColor: MISSING })

export function pointColors(cloud: Cloud, channel: Channel, ramp: Ramp, reverse: boolean, domain: Range) {
  if (channel.key === 'rgb') return cloud.rgb!
  const scale = resolveRamp(domain, ramp, reverse)
  const buffer = new Uint8Array(cloud.positions.length)
  const palette = new Map(channel.categories?.map((c) => [c.id, parseInt(c.color.slice(1), 16)]))
  const categorical = channel.key === 'instance' || channel.key === 'colorId' || !!channel.categories
  for (let i = 0; i < cloud.ids.length; i++) {
    const k = i * 3,
      v = channel.values[i]
    if (categorical) {
      let hex = palette.get(v)
      if (hex === undefined) {
        hex = parseInt(
          (channel.categoryColor?.(v) ?? categoricalColor(channel.key === 'colorId' && v === 0 ? -1 : v)).slice(1),
          16,
        )
        palette.set(v, hex)
      }
      buffer[k] = hex >> 16
      buffer[k + 1] = hex >> 8
      buffer[k + 2] = hex
    } else scale.writeRgb(buffer, k, v)
  }
  return buffer
}
