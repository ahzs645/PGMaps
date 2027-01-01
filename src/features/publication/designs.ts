import { hasLocalPoints } from './eligibility'
import type { FigureOptions, PublicationSource } from './model'

/** A reference identifies the graphic convention, never the provenance of the current measurements. */
export const STUDIES = {
  plate: {
    name: 'Overview, details and field photos',
    citation: 'Dai et al. (2023), Fig. 5',
    doi: '10.3390/rs15030596',
    hint: 'Pair an overview with four detail panels. Optionally add field photos from your device.',
  },
  seasonal: {
    name: 'Seasonal profiles and histograms',
    citation: 'Tomkins et al. (2026), Fig. 4',
    doi: '10.1038/s41467-026-75731-0',
    hint: 'Compare two measures by date, week or other ordered period. Use the same units for both series.',
  },
  corridor: {
    name: 'Transit corridor and station labels',
    citation: 'Uddin et al. (2023), Fig. 9',
    doi: '10.1371/journal.pone.0280275',
    hint: 'Use the existing polygon classification with point context and a station name column.',
  },
  susceptibility: {
    name: 'Susceptibility map and area shares',
    citation: 'Dai et al. (2023), Fig. 9',
    doi: '10.3390/rs15030596',
    hint: 'Four ordered classes with a proportional inset. Prefer an existing severity score. Any named places come from the point context layer.',
  },
  coordinates: {
    name: 'Point distribution on degree axes',
    citation: 'Cai et al. (2026), Fig. 7',
    doi: '10.1038/s41597-025-06534-z',
    hint: 'Plot unprojected longitude against latitude. Marker size is constant. This graph does not show metric distances.',
  },
  cells: {
    name: 'Hexagon atlas',
    citation: 'Caspari et al. (2024), Fig. 4',
    doi: '10.1038/s41597-024-03354-5',
    hint: 'Aggregate sites in metric hexagons or shade an existing polygon grid. The key and credits travel with the caption.',
  },
  density: {
    name: 'Density atlas',
    citation: 'Tennekes (2018), Fig. 15',
    doi: '10.18637/jss.v084.i06',
    hint: 'Use a quartic or Gaussian kernel on points or import precomputed density polygons. Add a river as line context.',
  },
  clusters: {
    name: 'Measurements and hot spots',
    citation: 'Li et al. (2025), Fig. 1A and E',
    doi: '10.1073/pnas.2417179122',
    hint: 'Compare measurements with Getis–Ord Gi* at a fixed distance. The two panels share an extent.',
  },
  ranks: {
    name: 'Log–log exceedance curves',
    citation: 'Wu et al. (2016), Fig. 2',
    doi: '10.1371/journal.pone.0164553',
    hint: 'Compare empirical distributions for two positive measures. Zero and negative values are omitted.',
  },
  regression: {
    name: 'Paired urban heat plots',
    citation: 'Cao et al. (2016), Fig. 1b and c',
    doi: '10.1038/ncomms12509',
    hint: 'Plot one response against two measures. The first uses a log axis. Lines use standard major axis regression.',
  },
} as const

export type Study = keyof typeof STUDIES
export type Design = 'map' | Study
export const DESIGNS: Record<Design, string> = {
  map: 'PGMaps print layout',
  ...Object.fromEntries(Object.entries(STUDIES).map(([key, item]) => [key, item.name])),
} as Record<Design, string>

export function acceptsContext(design: Design, source?: PublicationSource) {
  if (['coordinates', 'regression', 'seasonal', 'ranks'].includes(design)) return false
  return !source || design !== 'corridor' || source.geometry === 'point'
}

export function designsFor(s: PublicationSource, fields: string[]): Design[] {
  const choices: Design[] = ['map', 'plate']
  if (s.geometry === 'point') {
    choices.push('coordinates')
    if (hasLocalPoints(s)) {
      choices.push('cells', 'density')
      if (fields.length) choices.push('clusters')
    }
  }
  if (s.geometry === 'fill' && fields.length) choices.push('susceptibility', 'cells', 'density')
  if (s.geometry === 'fill') choices.push('corridor')
  if (fields.length >= 2) {
    choices.push('ranks')
    if (s.attributes.length >= 3) choices.push('seasonal')
  }
  if (fields.length >= 3) choices.push('regression')
  return choices
}

/** Keep a fully editable QGIS map in addition to a separate fixed-size paper illustration. */
export function studyDefaults(design: Study, s: PublicationSource, fields: string[]): Partial<FigureOptions> {
  const polygon = s.geometry === 'fill'
  const field = fields[0] ?? ''
  const base: Partial<FigureOptions> = {
    design,
    page: 'double',
    showPoints: false,
    chart: false,
    field,
    method: 'graduated',
    areaShare: false,
    classes: 5,
  }
  switch (design) {
    case 'seasonal': {
      // Periods such as a week number can themselves be numeric.
      const candidates = s.attributes.filter((a) => fields.length > 2 || !fields.includes(a.key))
      const group =
        candidates.find(
          (a) => a.type === 'datetime' || /(?:^|[_ -])(?:date|time|day|week|month|period|year)(?:$|[_ -])/i.test(a.key),
        ) ??
        candidates.find((a) => !fields.includes(a.key)) ??
        candidates[2]
      const measures = fields.filter((key) => key !== group?.key)
      return { ...base, field: measures[0], secondField: measures[1], groupField: group?.key ?? '' }
    }
    case 'corridor':
    case 'plate':
    case 'coordinates':
      return { ...base, method: 'layer', field: '' }
    case 'cells':
      return { ...base, classes: 7, method: polygon ? 'graduated' : 'hex', field: polygon ? field : '' }
    case 'susceptibility':
      return { ...base, classes: 4, areaShare: true, chart: true }
    case 'density':
      return { ...base, method: polygon ? 'graduated' : 'kde', field: polygon ? field : '' }
    case 'clusters':
      return { ...base, method: 'gi-star', classes: 6, page: 'comparison' }
    case 'ranks':
      return { ...base, secondField: fields[1] }
    case 'regression':
      return { ...base, secondField: fields[1], thirdField: fields[2] }
  }
}
