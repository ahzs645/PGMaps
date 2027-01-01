import type { Analysis, Region, Selection } from './analysis'
import { shared } from './analysis'
import { annual } from './display'

export const snapshotDate = '31 December 2026'
export const midpointRanges = { shared: shared.first + '–' + shared.last, full: '1939.5–2009.5' }
export const basisLabels = { interval: 'All intervals equally', unit: 'Each unit equally' }
export const colors: Record<Region, string> = { Coastal: '#1778a8', Interior: '#cc742d', Boreal: '#8b60bf' }
export const gradientLabels = {
  balance: 'Annual water balance (mm/yr)',
  temperature: 'Mean annual temperature (°C)',
  midpoint: 'Census interval midpoint (year)',
}
export const responseLabels = { turnover: 'Turnover', mortality: 'Mortality', recruitment: 'Recruitment' }

export function axesFrom(x: string | null, y: string | null) {
  return {
    gradient: x === 'temperature' || x === 'midpoint' ? x : 'balance',
    response: y === 'mortality' || y === 'recruitment' ? y : 'turnover',
  } as const
}

export type Axes = ReturnType<typeof axesFrom>

const catalogue = 'https://catalogue.data.gov.bc.ca/dataset/'
export const sources = {
  paper: 'https://doi.org/10.1111/1365-2745.70525',
  archive: 'https://doi.org/10.16904/envidat.827',
  plots: catalogue + '824e684b-4114-4a05-a490-aa56332b57f4',
  pests: catalogue + '450b67bb-02d5-4526-8bc0-ac7924125a1e',
  harvest: catalogue + 'b1b647a6-f271-42e0-9cd0-89ec24bce9f7',
  bc: 'https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc',
  climate: 'https://catalogue.ceda.ac.uk/uuid/c26a65020a5e4b80b20018f148556681/',
  uk: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
}

/** Use the same interpretation in the interactive article, print sheet and Document Kit files. */
export function regionalReading(result: Analysis, selection: Selection) {
  const [coast, interior, boreal] = result.regional
  if (selection.forest === 'broadleaf')
    return 'Only five broadleaf-dominated units qualify in the full record. One unit supplies every interior observation. Treat these as individual cases.'
  if (selection.forest === 'mixed')
    return 'Most mixed-forest observations come from the interior. No boreal unit met the mixed-forest definition. An empty region means there are no observations to compare.'
  if (!coast.measures || !boreal.measures || !interior.measures) return ''
  const summary =
    'Median turnover was ' +
    annual(coast.measures.turnover) +
    ' a year on the coast and ' +
    annual(boreal.measures.turnover) +
    ' among the ' +
    boreal.units +
    ' boreal units. '
  const higherMortality = interior.measures.mortality > interior.measures.recruitment
  const pattern = higherMortality
    ? 'Median mortality exceeded recruitment on the coast and in the interior. The boreal sample showed the reverse.'
    : 'Median recruitment exceeded mortality in the interior and the boreal sample. The coast showed the reverse.'
  const other = result.otherInterior
  if (!other || higherMortality === other.mortality > other.recruitment) return summary + pattern
  const alternative = selection.basis === 'interval' ? 'each unit' : 'each interval'
  return (
    summary +
    pattern +
    ' The interior pattern reverses when ' +
    alternative +
    ' counts equally, with ' +
    annual(other.mortality) +
    ' mortality and ' +
    annual(other.recruitment) +
    ' recruitment.'
  )
}

export function balanceReading(result: Analysis) {
  if (!result.interiorBalance) return null
  const { negative, nonnegative, overlap } = result.interiorBalance
  if (!negative.measures || !nonnegative.measures) return null
  const group = (rows: typeof negative) => ' (' + rows.intervals + ' intervals, ' + rows.units + ' units)'
  return {
    title: 'Water balance in interior conifer forests',
    finding:
      'Where potential evapotranspiration exceeded precipitation, median annual recruitment was ' +
      annual(negative.measures.recruitment) +
      group(negative) +
      '. Elsewhere in the interior it was ' +
      annual(nonnegative.measures.recruitment) +
      group(nonnegative) +
      '. Median mortality was ' +
      annual(negative.measures.mortality) +
      ' and ' +
      annual(nonnegative.measures.mortality) +
      ' per year, respectively.',
    limits:
      overlap +
      ' units contributed to both groups in different intervals. This comparison cannot separate climate from differences in species, stand age or disturbance.',
  }
}
