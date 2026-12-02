/**
 * A raster source's rows in the plan's legend: its classes or codes in the colours the plan draws
 * them, at the layer's opacity, under the source's name and year. DOM and network free.
 */
import { styleLegend } from '@/lib/rasterSources/style'
import type { RasterSource, RasterStyle } from '@/lib/rasterSources/types'
import type { PlanLegendSection } from '../planLegendModel'

const translucent = (hex: string, opacity: number) => {
  const v = parseInt(hex.slice(1), 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${opacity})`
}

export function rasterLegendSection({
  id,
  source,
  style = source.style,
  opacity,
  year,
  action,
}: {
  id: string
  source: RasterSource
  style?: RasterStyle
  opacity: number
  year?: number
  action?: PlanLegendSection['action']
}): PlanLegendSection {
  const unit = source.values?.unit ?? ''
  return {
    id,
    title: source.label,
    description: `${year ? `${year} · ` : ''}${source.id.startsWith('my:') ? 'yours' : source.licence}`,
    ...(action ? { action } : {}),
    entries: (style ? styleLegend(style, unit) : []).map((row, i) => ({
      id: `${id}-${i}`,
      label: row.label.replace(/\s*-\s*/, '–'),
      color: translucent(row.color, opacity),
      shape: 'square' as const,
    })),
  }
}
