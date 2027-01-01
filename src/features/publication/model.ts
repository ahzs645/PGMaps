import { hasLocalPoints } from './eligibility'
import { DESIGNS, designsFor, studyDefaults, type Design } from './designs'
import { isMeasureCandidate, type AttributeSchema } from '@/lib/featureAttributes'
import { RAMPS, type LayerGeometry, type LayerStyle, type RampId, type StyleClassification } from '@/lib/layerStyle'

export type PolygonOutline = 'standard' | 'fine' | 'none'

/** One workspace layer after its own filters. Print and analysis never mutate these features. */
export interface PublicationSource {
  id: string
  name: string
  credit: string
  geometry: LayerGeometry
  attributes: AttributeSchema[]
  features: GeoJSON.Feature[]
  style: LayerStyle
  skipped?: number
  geometryError?: string
  hidden?: boolean
  styleNote?: string
  polygonOutline?: PolygonOutline
}

export const MAX_PRINT_FEATURES = 50_000
export const MAX_PRINT_VERTICES = 650_000

export const METHODS = {
  layer: 'Current layer style',
  graduated: 'Graduated colours',
  kde: 'Heatmap · kernel density',
  idw: 'Interpolated values · IDW',
  hex: 'Hexagonal aggregation',
  'gi-star': 'Hot and cold spots · Gi*',
} as const

export const PAGES = {
  double: { name: 'Double column', width: 170, height: 118 },
  single: { name: 'Single column', width: 85, height: 145 },
  comparison: { name: 'Side by side', width: 170, height: 143 },
  a4: { name: 'A4 landscape', width: 297, height: 210 },
  letter: { name: 'Letter landscape', width: 279.4, height: 215.9 },
} as const

export type Method = keyof typeof METHODS
export type Page = keyof typeof PAGES
export interface FigureOptions {
  method: Method
  design: Design
  secondField: string
  thirdField: string
  groupField: string
  contextLabelField: string
  kernel: 'quartic' | 'gaussian'
  legendTitle: string
  classField: string
  breaks: number[]
  page: Page
  title: string
  credit: string
  field: string
  units: string
  labelField: string
  /** Blank means use the full source extent to propose a distance, independent of the zoom. */
  distance: number | null
  ramp: RampId
  classification: StyleClassification
  classes: number
  showPoints: boolean
  polygonOutline?: PolygonOutline
  chart: boolean
  areaShare: boolean
  dpi: 300 | 600
}

export function measures(source: PublicationSource) {
  return source.attributes.filter(isMeasureCandidate)
}

export function methodsFor(source: PublicationSource): Method[] {
  const hasValues = measures(source).length > 0
  const methods: Method[] = ['layer']
  if (hasValues) methods.push('graduated')
  if (hasLocalPoints(source)) {
    methods.push('kde', 'hex')
    if (hasValues) methods.push('idw', 'gi-star')
  }
  return methods
}

export function needsField(method: Method) {
  return method === 'graduated' || method === 'idw' || method === 'gi-star'
}

export function defaultOptions(source: PublicationSource): FigureOptions {
  return {
    method: 'layer',
    design: 'map',
    secondField: '',
    thirdField: '',
    groupField: '',
    contextLabelField: '',
    kernel: 'quartic',
    classField: '',
    legendTitle: '',
    breaks: [],
    page: 'double',
    title: source.name.slice(0, 100),
    credit: source.credit.slice(0, 160),
    field: '',
    units: '',
    labelField: '',
    distance: null,
    ramp: 'blues',
    classification: 'equal-interval',
    classes: 5,
    showPoints: true,
    ...(source.polygonOutline && { polygonOutline: source.polygonOutline }),
    chart: true,
    areaShare: false,
    dpi: 300,
  }
}

/** Shared by the form, agent input validation and saved JSON templates. */
export const optionSchema = {
  design: {
    type: 'string',
    enum: Object.keys(DESIGNS),
    description:
      'The design controls the analysis and layout for paper figures. Choose map for a standard print layout.',
  },
  secondField: {
    type: 'string',
    maxLength: 4096,
    description: 'Second measure for ranks and seasonal plots, or the first predictor (log scale) for regression.',
  },
  thirdField: { type: 'string', maxLength: 4096, description: 'Second predictor (linear scale) for regression.' },
  legendTitle: { type: 'string', maxLength: 60, description: 'Optional legend heading for classified results.' },
  classField: {
    type: 'string',
    maxLength: 4096,
    description: 'Optional source field with one consistent label for each numeric polygon class.',
  },
  contextLabelField: { type: 'string', maxLength: 4096, description: 'Name column on the separate context layer.' },
  kernel: {
    type: 'string',
    enum: ['quartic', 'gaussian'],
    description: 'Density kernel. Distance sets the quartic radius or Gaussian standard deviation in metres.',
  },
  groupField: {
    type: 'string',
    maxLength: 4096,
    description: 'Period column for seasonal plots, or an optional group for regression marker colours.',
  },
  breaks: {
    type: 'array',
    items: { type: 'number' },
    maxItems: 11,
    description: 'Optional strictly increasing lower bounds of all but the first colour class.',
  },
  method: { type: 'string', enum: Object.keys(METHODS) },
  page: { type: 'string', enum: Object.keys(PAGES) },
  title: { type: 'string', maxLength: 100 },
  credit: { type: 'string', maxLength: 160 },
  field: { type: 'string', maxLength: 4096, description: 'Numeric column. Omit for unweighted KDE or hex counts.' },
  units: { type: 'string', maxLength: 20 },
  labelField: { type: 'string', maxLength: 4096 },
  distance: {
    type: ['number', 'null'],
    minimum: 1,
    maximum: 500000,
    description: 'Metres for the radius, Gaussian standard deviation or hexagon side. Null for automatic.',
  },
  ramp: { type: 'string', enum: Object.keys(RAMPS) },
  classification: { type: 'string', enum: ['equal-interval', 'quantile'] },
  classes: { type: 'integer', minimum: 3, maximum: 7 },
  showPoints: { type: 'boolean' },
  polygonOutline: {
    type: 'string',
    enum: ['standard', 'fine', 'none'],
    description: 'Polygon edges on the live map. Use fine for intricate boundaries.',
  },
  chart: { type: 'boolean' },
  areaShare: {
    type: 'boolean',
    description: 'For polygon layers, weight class percentages by polygon area instead of feature count.',
  },
  dpi: { type: 'integer', enum: [300, 600] },
}

export function readOptions(input: unknown, source: PublicationSource): FigureOptions {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected figure settings.')
  for (const [key, value] of Object.entries(input)) {
    if (!Object.prototype.hasOwnProperty.call(optionSchema, key)) throw Error(`Unknown figure setting: ${key}.`)
    const rule = optionSchema[key as keyof FigureOptions]
    if (key === 'distance' && value === null) continue
    if (rule.type === 'array' && 'maxItems' in rule) {
      if (
        !Array.isArray(value) ||
        value.length > rule.maxItems ||
        value.some((x, i) => !Number.isFinite(x) || (i > 0 && x <= value[i - 1]))
      )
        throw Error('Use up to 11 finite, strictly increasing class breaks.')
      continue
    }
    const valid =
      rule.type === 'string'
        ? typeof value === 'string' && (!('maxLength' in rule) || value.length <= rule.maxLength)
        : rule.type === 'boolean'
          ? typeof value === 'boolean'
          : typeof value === 'number' &&
            Number.isFinite(value) &&
            (rule.type !== 'integer' || Number.isInteger(value)) &&
            (!('minimum' in rule) || (rule.minimum <= value && value <= rule.maximum))
    if (!valid || ('enum' in rule && !(rule.enum as unknown[]).includes(value)))
      throw Error(`Invalid figure setting: ${key}.`)
  }
  const options = { ...defaultOptions(source), ...input }
  const fields = measures(source).map((a) => a.key)
  if (
    options.classField &&
    (source.geometry !== 'fill' || !source.attributes.some((a) => a.key === options.classField))
  )
    throw Error('Choose a polygon field for the class labels.')
  if (options.design !== 'map') {
    if (!designsFor(source, fields).includes(options.design))
      throw Error('Choose a paper design supported by this geometry and its numeric columns.')
    const defaults = studyDefaults(options.design, source, fields)
    const { field, secondField, thirdField, groupField, ...fixed } = defaults
    if (!('groupField' in input)) options.groupField = groupField ?? ''
    if (!('field' in input)) options.field = field ?? ''
    if (!('secondField' in input)) options.secondField = secondField ?? ''
    if (!('thirdField' in input)) options.thirdField = thirdField ?? ''
    Object.assign(options, fixed)
    if (options.design === 'ranks' || options.design === 'regression' || options.design === 'seasonal') {
      const keys = [options.field, options.secondField]
      if (options.design === 'regression') keys.push(options.thirdField)
      if (keys.some((k) => !fields.includes(k)) || new Set(keys).size !== keys.length)
        throw Error('Choose distinct numeric columns for the graph.')
      if (options.design === 'seasonal' && (!options.groupField || keys.includes(options.groupField)))
        throw Error('Select a separate period column for the chart.')
      if (options.groupField && !source.attributes.some((a) => a.key === options.groupField))
        throw Error('Choose a valid grouping column.')
    }
  }
  if (options.breaks.length) {
    if (options.method === 'layer' || options.method === 'gi-star')
      throw Error('Custom breaks need a graduated measurement, density, IDW or hexagons.')
    if (options.design === 'susceptibility' && options.breaks.length !== 3)
      throw Error('Supply three breaks for four susceptibility classes.')
  }
  if (!methodsFor(source).includes(options.method))
    throw Error(
      'Choose a method supported by the layer. Distance analyses require individual points in one local UTM area and, for IDW or Gi*, a numeric column.',
    )
  if (options.areaShare && source.geometry !== 'fill') throw Error('Area shares need a polygon source.')
  if (options.field && !measures(source).some((a) => a.key === options.field))
    throw Error('Choose an available numeric column.')
  if (needsField(options.method) && !options.field) throw Error('Choose a numeric column for this method.')
  if (options.labelField && !source.attributes.some((a) => a.key === options.labelField))
    throw Error('Choose an available label column.')
  if (!options.title.trim() || !options.credit.trim()) throw Error('Add a title and source credit before export.')
  return options
}

export const TEMPLATE_SCHEMA = 'pgmaps-publication-v1'
export function figureTemplate(options: FigureOptions) {
  return JSON.stringify({ schema: TEMPLATE_SCHEMA, options }, null, 2)
}

export function readTemplate(text: string, source: PublicationSource, overrides: Record<string, unknown> = {}) {
  let input
  try {
    input = JSON.parse(text)
  } catch {
    throw Error('Choose a valid PGMaps publication settings file.')
  }
  if (input?.schema !== TEMPLATE_SCHEMA) throw Error('Choose a PGMaps publication template (.json).')
  if (!input.options || typeof input.options !== 'object' || Array.isArray(input.options))
    throw Error('Expected figure settings.')
  return readOptions({ ...input.options, ...overrides }, source)
}
