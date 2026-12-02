/**
 * The canopy height layer's rows in the plan's legend: its classes in the colours the plan draws them,
 * at the layer's opacity, and the imagery years under the view. One section among the plan's, so the
 * Map PDF prints it with the rest. DOM and network free.
 */
import type { RasterClass } from '@/lib/forestry/blockSheet/styles'
import type { DrawnCanopySourceId } from '@/lib/forestry/canopy/canopySources'
import type { PlanLegendSection } from '../planLegendModel'

/** The outline of an area drawn for saving the canopy. */
export const CANOPY_AREA_COLOR = '#be185d'

/** A class's colour as the layer shows it over white: its colour at the layer's opacity. */
function translucent(hex: string, opacity: number) {
  const v = parseInt(hex.slice(1), 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${opacity})`
}

/** A class label for the legend: `5–10 m`, `40 m and over`. */
export function canopyClassLabel(c: RasterClass) {
  if (c.min !== undefined && c.max !== undefined) return `${c.min}–${c.max} m`
  if (c.min !== undefined) return `${c.min} m and over`
  return `Under ${c.max} m`
}

/** What the legend says of each source under its title. */
const SOURCE_NOTE: Record<DrawnCanopySourceId, string> = {
  'meta-chm-v2': 'Meta CHM v2 · modelled, not measured',
  'eth-2020': 'ETH 2020, 10 m · modelled, not measured',
  'own-chm': 'From your own files',
}

export function canopyLegendSection({
  classes,
  opacity,
  source = 'meta-chm-v2',
  imagery,
  action,
}: {
  classes: readonly RasterClass[]
  opacity: number
  source?: DrawnCanopySourceId
  /** The imagery years under the view, e.g. `2016–2020`. */
  imagery?: string | null
  action?: PlanLegendSection['action']
}): PlanLegendSection {
  return {
    id: 'canopy-height',
    title: 'Canopy height',
    description: `${SOURCE_NOTE[source]} · under 5 m clear${imagery ? ` · imagery ${imagery}` : ''}`,
    ...(action ? { action } : {}),
    entries: classes
      .filter((c) => c.color)
      .map((c, i) => ({
        id: `canopy-height-${i}`,
        label: canopyClassLabel(c),
        color: translucent(c.color!, opacity),
        shape: 'square' as const,
      })),
  }
}
