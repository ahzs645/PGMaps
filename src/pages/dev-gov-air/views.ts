/**
 * The twelve maps of B.C.'s air-monitoring visualization (bcgov/air-monitoring-visualization, Apache-2.0)
 * as views of one map. Class breaks and colours are copied from each source renderer
 * (`readings/map_*.html`); a value on a boundary takes the higher class, as there. The objectives are the
 * ones those maps print. They are the maps' own figures, not a standards authority: the source disagreed
 * with itself (NO₂ 60, 70 or 100 ppb), and this page uses one figure per measurement, the pollutant map's.
 */

export interface AirClass {
  /** Lowest value in the class, inclusive. */
  min: number
  color: string
  label: string
}

export interface Objective {
  field: string
  value: number
  unit: string
  /** The sentence the source map prints under its legend. */
  note: string
}

export type ViewId =
  | 'aqhi'
  | 'stations'
  | 'pm25'
  | 'pm25-24hr'
  | 'pm10'
  | 'pm10-24hr'
  | 'o3'
  | 'o3-8hr'
  | 'no2'
  | 'so2'
  | 'trs'

export interface AirView {
  id: ViewId
  /** The source map's tab name. */
  tab: string
  title: string
  /** `aqhi` maps AQHI areas; the others map stations. */
  kind: 'aqhi' | 'station'
  /** Station field the view colours by; none for the AQHI and all-station views. */
  field?: string
  period?: string
  unit?: string
  /** Highest class first, as the source renderers add them. */
  classes: AirClass[]
  noData: string
  objective?: Objective
  /** What the source legend says under the classes. */
  legendNote?: string
  sourcePage: string
}

export const AQHI_COLORS = [
  '#00ccff',
  '#0099cc',
  '#006699',
  '#ffff00',
  '#ffcc00',
  '#ff9933',
  '#ff6666',
  '#ff0000',
  '#cc0000',
  '#990000',
  '#660000',
] as const
export const AQHI_MISSING = '#9b9b9b'
/** The pollutant legends' one colour outside the AQHI scale. */
const OLIVE = '#A18A14'

export interface AqhiCategory {
  id: 'low' | 'moderate' | 'high' | 'very-high'
  label: string
  range: string
  min: number
  color: string
  atRisk: string
  general: string
}

/** The health messages from the source's AQHI modal (Environment and Climate Change Canada). */
export const AQHI_CATEGORIES: AqhiCategory[] = [
  {
    id: 'low',
    label: 'Low',
    range: '1–3',
    min: 1,
    color: '#0099cc',
    atRisk: 'Enjoy your usual outdoor activities.',
    general: 'Ideal air quality for outdoor activities.',
  },
  {
    id: 'moderate',
    label: 'Moderate',
    range: '4–6',
    min: 4,
    color: '#ffcc00',
    atRisk: 'Consider reducing or rescheduling strenuous activities outdoors if you are experiencing symptoms.',
    general:
      'No need to modify your usual outdoor activities unless you experience symptoms such as coughing and throat irritation.',
  },
  {
    id: 'high',
    label: 'High',
    range: '7–10',
    min: 7,
    color: '#ff0000',
    atRisk: 'Reduce or reschedule strenuous activities outdoors. Children and the elderly should also take it easy.',
    general:
      'Consider reducing or rescheduling strenuous activities outdoors if you experience symptoms such as coughing and throat irritation.',
  },
  {
    id: 'very-high',
    label: 'Very high',
    range: 'Above 10',
    min: 11,
    color: '#660000',
    atRisk:
      'Avoid strenuous activities outdoors. Children and the elderly should also avoid outdoor physical exertion.',
    general:
      'Reduce or reschedule strenuous activities outdoors, especially if you experience symptoms such as coughing and throat irritation.',
  },
]

/** The AQHI index as the source draws it: rounded half up, 11 and above is `10+`. */
export function aqhiIndex(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null
  return Math.min(11, Math.max(1, Math.floor(value + 0.5)))
}
export const aqhiColor = (value: number | null | undefined) => {
  const index = aqhiIndex(value)
  return index == null ? null : AQHI_COLORS[index - 1]
}
export const aqhiLabel = (index: number) => (index >= 11 ? '10+' : String(index))
export function aqhiCategory(value: number | null | undefined): AqhiCategory | null {
  const index = aqhiIndex(value)
  if (index == null) return null
  return [...AQHI_CATEGORIES].reverse().find((category) => index >= category.min) ?? null
}

const aqhiClasses: AirClass[] = AQHI_COLORS.map((color, i) => ({
  min: i === 0 ? 0 : i + 0.5,
  color,
  label: `${aqhiLabel(i + 1)} · ${aqhiCategory(i + 1)?.label ?? ''} risk`,
})).reverse()

const steps = (rows: [number, string][], unit: string): AirClass[] =>
  rows.map(([min, color], i) => {
    const above = rows[i - 1]?.[0]
    return { min, color, label: above == null ? `${min}+ ${unit}` : `${min}–${above} ${unit}` }
  })
const risk = (rows: [number, string][], unit: string): AirClass[] =>
  steps(rows, unit).map((item, i) => ({
    ...item,
    label: `${item.label} · ${['High', 'Moderate', 'Low'][i] ?? ''} health risk`,
  }))

const UG = 'µg/m³'
const PPB = 'ppb'

const objectives = {
  PM25_24: {
    field: 'PM25_24',
    value: 25,
    unit: UG,
    note: 'The provincial objective for PM2.5 is 25 µg/m³ averaged over 24 hours.',
  },
  PM10_24: {
    field: 'PM10_24',
    value: 50,
    unit: UG,
    note: 'The provincial objective for PM10 is 50 µg/m³ averaged over 24 hours.',
  },
  O3_8: {
    field: 'O3_8',
    value: 62,
    unit: PPB,
    note: 'The provincial objective for ozone is 62 ppb averaged over 8 hours.',
  },
  NO2: { field: 'NO2', value: 60, unit: PPB, note: 'The provincial objective for NO₂ is 60 ppb averaged over 1 hour.' },
  SO2: { field: 'SO2', value: 70, unit: PPB, note: 'The provincial objective for SO₂ is 70 ppb averaged over 1 hour.' },
  TRS: { field: 'TRS', value: 5, unit: PPB, note: 'The provincial objective for TRS is 5 ppb averaged over 1 hour.' },
} satisfies Record<string, Objective>
export const OBJECTIVES: Record<string, Objective> = objectives

const SOURCE = 'https://www.env.gov.bc.ca/epd/bcairquality/readings/'

export const VIEWS: AirView[] = [
  {
    id: 'aqhi',
    tab: 'AQHI',
    title: 'Air Quality Health Index',
    kind: 'aqhi',
    classes: aqhiClasses,
    noData: 'Currently unavailable',
    legendNote:
      'If the AQHI has risen to 7 (high health risk), it is usually because of smoke particles (PM2.5) in this community.',
    sourcePage: `${SOURCE}find-stations-map.html`,
  },
  {
    id: 'pm25',
    tab: 'PM2.5',
    title: 'Fine particulate matter (PM2.5), 1 hour',
    kind: 'station',
    field: 'PM25',
    period: '1 hour',
    unit: UG,
    classes: steps(
      [
        [500, '#660000'],
        [250, '#990000'],
        [100, '#cc0000'],
        [80, '#ff0000'],
        [60, '#ff6666'],
        [40, '#ff9933'],
        [25, '#ffff00'],
        [15, OLIVE],
        [5, '#0099cc'],
        [0, '#00ccff'],
      ],
      UG,
    ),
    noData: 'No PM2.5 data',
    objective: objectives.PM25_24,
    legendNote: 'There is no objective for a 1-hour average; the 24-hour objective is 25 µg/m³.',
    sourcePage: `${SOURCE}find-stations-map-PM25.html`,
  },
  {
    id: 'pm25-24hr',
    tab: 'PM2.5 (24 h)',
    title: 'Fine particulate matter (PM2.5), 24-hour average',
    kind: 'station',
    field: 'PM25_24',
    period: '24 hours',
    unit: UG,
    classes: risk(
      [
        [25, '#ff0000'],
        [15, '#ffff00'],
        [0, '#0099cc'],
      ],
      UG,
    ),
    noData: 'No PM2.5 data',
    objective: objectives.PM25_24,
    sourcePage: `${SOURCE}find-stations-map-PM25-24hr.html`,
  },
  {
    id: 'pm10',
    tab: 'PM10',
    title: 'Coarse particulate matter (PM10), 1 hour',
    kind: 'station',
    field: 'PM10',
    period: '1 hour',
    unit: UG,
    classes: steps(
      [
        [150, '#990000'],
        [50, '#ff0000'],
        [40, '#ff9933'],
        [30, '#ffff00'],
        [20, OLIVE],
        [10, '#0099cc'],
        [0, '#00ccff'],
      ],
      UG,
    ),
    noData: 'No PM10 data',
    objective: objectives.PM10_24,
    legendNote: 'There is no objective for a 1-hour average; the 24-hour objective is 50 µg/m³.',
    sourcePage: `${SOURCE}find-stations-map-PM10.html`,
  },
  {
    id: 'pm10-24hr',
    tab: 'PM10 (24 h)',
    title: 'Coarse particulate matter (PM10), 24-hour average',
    kind: 'station',
    field: 'PM10_24',
    period: '24 hours',
    unit: UG,
    classes: risk(
      [
        [50, '#ff0000'],
        [25, '#ffff00'],
        [0, '#0099cc'],
      ],
      UG,
    ),
    noData: 'No PM10 data',
    objective: objectives.PM10_24,
    sourcePage: `${SOURCE}find-stations-map-PM10-24hr.html`,
  },
  {
    id: 'o3',
    tab: 'O₃',
    title: 'Ground-level ozone (O₃), 1 hour',
    kind: 'station',
    field: 'O3',
    period: '1 hour',
    unit: PPB,
    classes: steps(
      [
        [82, '#990000'],
        [62, '#ff0000'],
        [45, '#ff9933'],
        [35, '#ffff00'],
        [25, OLIVE],
        [15, '#0099cc'],
        [0, '#00ccff'],
      ],
      PPB,
    ),
    noData: 'No ozone data',
    objective: objectives.O3_8,
    legendNote:
      'There is no provincial or federal 1-hour ozone objective; a superseded national objective of 82 ppb is used for air quality advisories.',
    sourcePage: `${SOURCE}find-stations-map-O3.html`,
  },
  {
    id: 'o3-8hr',
    tab: 'O₃ (8 h)',
    title: 'Ground-level ozone (O₃), 8-hour average',
    kind: 'station',
    field: 'O3_8',
    period: '8 hours',
    unit: PPB,
    classes: risk(
      [
        [62, '#ff0000'],
        [31, '#ffff00'],
        [0, '#0099cc'],
      ],
      PPB,
    ),
    noData: 'No ozone data',
    objective: objectives.O3_8,
    sourcePage: `${SOURCE}find-stations-map-O3-8hr.html`,
  },
  {
    id: 'no2',
    tab: 'NO₂',
    title: 'Nitrogen dioxide (NO₂), 1 hour',
    kind: 'station',
    field: 'NO2',
    period: '1 hour',
    unit: PPB,
    classes: steps(
      [
        [60, '#990000'],
        [50, '#ff0000'],
        [40, '#ff9933'],
        [30, '#ffff00'],
        [20, OLIVE],
        [10, '#0099cc'],
        [0, '#00ccff'],
      ],
      PPB,
    ),
    noData: 'No NO₂ data',
    objective: objectives.NO2,
    sourcePage: `${SOURCE}find-stations-map-NO2.html`,
  },
  {
    id: 'so2',
    tab: 'SO₂',
    title: 'Sulphur dioxide (SO₂), 1 hour',
    kind: 'station',
    field: 'SO2',
    period: '1 hour',
    unit: PPB,
    classes: steps(
      [
        [185, '#990000'],
        [150, '#ff0000'],
        [110, '#ff9933'],
        [70, '#ffff00'],
        [50, OLIVE],
        [30, '#0099cc'],
        [0, '#00ccff'],
      ],
      PPB,
    ),
    noData: 'No SO₂ data',
    objective: objectives.SO2,
    sourcePage: `${SOURCE}find-stations-map-SO2.html`,
  },
  {
    id: 'trs',
    tab: 'TRS',
    title: 'Total reduced sulphur (TRS), 1 hour',
    kind: 'station',
    field: 'TRS',
    period: '1 hour',
    unit: PPB,
    classes: risk(
      [
        [5, '#ff0000'],
        [3, '#ffff00'],
        [0, '#0099cc'],
      ],
      PPB,
    ),
    noData: 'No TRS data',
    objective: objectives.TRS,
    sourcePage: `${SOURCE}find-stations-map-TRS.html`,
  },
  {
    id: 'stations',
    tab: 'All stations',
    title: 'All air monitoring stations',
    kind: 'station',
    classes: [],
    noData: 'Station',
    sourcePage: `${SOURCE}find-stations-map-ALL.html`,
  },
]

export const viewById = (id: string | null | undefined): AirView => VIEWS.find((v) => v.id === id) ?? VIEWS[0]

/** First class, from the top, whose minimum the value reaches; a negative reading is still in the lowest. */
export function classify(view: AirView, value: number | null | undefined): AirClass | null {
  if (value == null || !Number.isFinite(value) || !view.classes.length) return null
  return view.classes.find((item) => value >= item.min) ?? view.classes[view.classes.length - 1]
}

/** The view's value for a record: a station field or an AQHI area's observed (or forecast) value. */
export interface Measures {
  [field: string]: number | null
}

/** Readable names and units for every field a station or history publishes. */
export const FIELDS: Record<string, { label: string; unit?: string; group: 'pollutant' | 'average' | 'weather' }> = {
  PM25: { label: 'PM2.5', unit: UG, group: 'pollutant' },
  PM10: { label: 'PM10', unit: UG, group: 'pollutant' },
  O3: { label: 'O₃', unit: PPB, group: 'pollutant' },
  NO2: { label: 'NO₂', unit: PPB, group: 'pollutant' },
  NO: { label: 'NO', unit: PPB, group: 'pollutant' },
  NOX: { label: 'NOₓ', unit: PPB, group: 'pollutant' },
  SO2: { label: 'SO₂', unit: PPB, group: 'pollutant' },
  TRS: { label: 'TRS', unit: PPB, group: 'pollutant' },
  H2S: { label: 'H₂S', unit: PPB, group: 'pollutant' },
  CO: { label: 'CO', unit: 'ppm', group: 'pollutant' },
  HF: { label: 'HF', unit: PPB, group: 'pollutant' },
  PM25_24: { label: 'PM2.5 (24 h)', unit: UG, group: 'average' },
  PM10_24: { label: 'PM10 (24 h)', unit: UG, group: 'average' },
  O3_8: { label: 'O₃ (8 h)', unit: PPB, group: 'average' },
  NO2_24: { label: 'NO₂ (24 h)', unit: PPB, group: 'average' },
  NO_24: { label: 'NO (24 h)', unit: PPB, group: 'average' },
  NOX_24: { label: 'NOₓ (24 h)', unit: PPB, group: 'average' },
  SO2_24: { label: 'SO₂ (24 h)', unit: PPB, group: 'average' },
  TRS_24: { label: 'TRS (24 h)', unit: PPB, group: 'average' },
  H2S_24: { label: 'H₂S (24 h)', unit: PPB, group: 'average' },
  CO_8HR: { label: 'CO (8 h)', unit: 'ppm', group: 'average' },
  AQHI: { label: 'AQHI', group: 'pollutant' },
  AQHI_INT: { label: 'AQHI (index)', group: 'pollutant' },
  TEMP: { label: 'Temperature', unit: '°C', group: 'weather' },
  TEMP_MEAN: { label: 'Temperature', unit: '°C', group: 'weather' },
  HUMIDITY: { label: 'Humidity', unit: '%', group: 'weather' },
  WDIR_VEC: { label: 'Wind direction', unit: '°', group: 'weather' },
  WDIR_VECT: { label: 'Wind direction', unit: '°', group: 'weather' },
  WDIR_UVEC: { label: 'Wind direction', unit: '°', group: 'weather' },
  WSPD_SCLR: { label: 'Wind speed', unit: 'm/s', group: 'weather' },
  WSPD_VECT: { label: 'Wind speed', unit: 'm/s', group: 'weather' },
  BAR_PRESSURE: { label: 'Pressure', unit: 'kPa', group: 'weather' },
  BAR_PRESS: { label: 'Pressure', unit: 'kPa', group: 'weather' },
  PRECIPITATION: { label: 'Precipitation', unit: 'mm', group: 'weather' },
  PRECIP: { label: 'Precipitation', unit: 'mm', group: 'weather' },
  SNOWDEPTH: { label: 'Snow depth', unit: 'cm', group: 'weather' },
}
export const fieldLabel = (field: string) => FIELDS[field]?.label ?? field
/** Station CSV units win: the source sometimes reports a gas in ppm. */
export const fieldUnit = (field: string, units?: Record<string, string>) => {
  const unit = units?.[field] ?? FIELDS[field]?.unit
  return unit === 'ug/m3' ? UG : unit === 'Deg.C' ? '°C' : unit === 'Deg.' ? '°' : unit === '% RH' ? '%' : unit
}

/** Field order for pickers and readings, pollutants then rolling averages then weather. */
export const FIELD_ORDER = Object.keys(FIELDS)
export const byFieldOrder = (a: string, b: string) => {
  const ia = FIELD_ORDER.indexOf(a)
  const ib = FIELD_ORDER.indexOf(b)
  return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b)
}
/** Wind direction is an angle: plotted as points, never a line through 0/360. */
export const isDirection = (field: string) => /^WDIR/.test(field)
