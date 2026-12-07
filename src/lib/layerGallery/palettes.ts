/**
 * The colours and class names a prepared categorical raster is drawn and read in. The CCISS colours
 * live once, in `src/lib/cciss/palette.ts`, which the CCISS page reads too. DOM and network free.
 */
import {
  SUITABILITY_LEGEND,
  TRACE_UNCERTAIN_LEGEND,
  suitabilityColor,
  traceColor,
  traceLabel,
  feasibilityClass,
  type Rgba,
} from '@/lib/cciss/palette'
import type { CategoricalPaletteId } from './types'

export interface CategoricalPalette {
  color: (value: number) => Rgba
  /** The class a value is, as a person reads it. */
  label: (value: number) => string
  legend: readonly { label: string; color: string }[]
}

export const CATEGORICAL_PALETTES: Record<CategoricalPaletteId, CategoricalPalette> = {
  'cciss-suitability': {
    color: suitabilityColor,
    label: feasibilityClass,
    // The numeric map draws no unsuitable class: those cells are left empty.
    legend: SUITABILITY_LEGEND.slice(0, 3),
  },
  // CCISS Spatial's own published pictures: the three classes and unsuitable ground in near-white.
  'cciss-published': {
    color: traceColor,
    label: traceLabel,
    legend: SUITABILITY_LEGEND,
  },
  'cciss-trace': {
    color: traceColor,
    label: traceLabel,
    legend: [...SUITABILITY_LEGEND, TRACE_UNCERTAIN_LEGEND],
  },
}
