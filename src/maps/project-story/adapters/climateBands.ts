import {
  selectBand,
  type Product,
  type Selection,
} from '../../../../vendor/bcdatamapper/datascrapers/climate/climatedata-ca/bc-climate/deckgl.mjs'
import type { ProjectStoryLayerDef } from '@/lib/projectPackages'

type Layer = Pick<ProjectStoryLayerDef, 'data' | 'climate'>

export function bandSelection({ climate }: Layer): Selection {
  const { horizon, percentile, season, measure, baseline } = climate!
  return { horizon, percentile, season, measure, baseline }
}

/** The visible band comes first. Other chapters may be cached from the same response. */
export function storyBands(
  current: Layer,
  layers: readonly Layer[],
  product: Product,
  index: number,
  source = (path: string) => path,
) {
  const url = source(current.data)
  const indices = new Set([index])
  for (const layer of layers) {
    if (layer.climate?.product !== product.id || source(layer.data) !== url) continue
    try {
      indices.add(selectBand(product, bandSelection(layer)).index)
    } catch {
      // Validate missing bands when their chapter opens, without breaking the current chapter.
    }
  }
  return [...indices]
}
export function scenarioName(scenario?: string) {
  return scenario === 'ssp585' ? 'SSP5-8.5' : (scenario ?? 'Scenario not specified')
}

export function climateReading(p: Selection & { value: number; units: string; cellId: string }, scenario: string) {
  return {
    title: new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 }).format(p.value) + ' ' + p.units,
    period: [p.horizon, p.percentile?.toUpperCase() ?? 'Archive (no percentile)', p.season].join(' · '),
    method: [p.measure === 'absolute' ? 'Absolute climatology' : 'Source delta from ' + p.baseline, scenario].join(
      ' · ',
    ),
    cell: 'Cell ' + p.cellId,
    stored: 'Stored value ' + p.value + ' ' + p.units,
  }
}
