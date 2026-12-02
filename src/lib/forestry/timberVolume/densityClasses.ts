/**
 * The volume density classes every map and legend of the timber volume page draws: m³/ha, the same
 * whichever source (VRI stands, an imported raster, the biomass scenario), so two maps read alike.
 * A class holds `min < value <= max`, as the block sheet's do. DOM and network free.
 */
import type { RasterClassStyle } from '@/lib/rasterSources/types'

export const VOLUME_DENSITY_STYLE: RasterClassStyle = {
  kind: 'classes',
  classes: [
    { max: 0, color: null, label: '0' },
    { min: 0, max: 50, color: '#ffffcc', label: '0 - 50' },
    { min: 50, max: 100, color: '#d9f0a3', label: '50 - 100' },
    { min: 100, max: 200, color: '#addd8e', label: '100 - 200' },
    { min: 200, max: 300, color: '#78c679', label: '200 - 300' },
    { min: 300, max: 400, color: '#31a354', label: '300 - 400' },
    { min: 400, max: 500, color: '#006837', label: '400 - 500' },
    { min: 500, color: '#00441b', label: '500 +' },
  ],
}

/** The colour of no value at all (VRI with no volume at the utilization): grey hatch-like, not 0. */
export const VOLUME_UNKNOWN_COLOR = '#d4d4d8'

/** A MapLibre `step` expression over `density`, the classes' colours, grey where null. */
export function densityFillExpression(): unknown[] {
  const coloured = VOLUME_DENSITY_STYLE.classes.filter((c) => c.color && c.min !== undefined)
  const steps: unknown[] = ['step', ['get', 'density'], 'rgba(255, 255, 255, 0)']
  // MapLibre's step takes a stop at and above its value; a class is `min < v`, close enough at whole m³.
  for (const c of coloured) steps.push(c.min! + 1e-9, c.color)
  return ['case', ['==', ['typeof', ['get', 'density']], 'number'], steps, VOLUME_UNKNOWN_COLOR]
}
