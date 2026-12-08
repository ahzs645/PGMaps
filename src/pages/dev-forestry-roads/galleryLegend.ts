/**
 * The layer gallery's shown layers in the plan's legend: each under its own name, its rows as the
 * publisher's legend gives them (`docs/layer-gallery.md`). DOM and network free.
 */
import type { GalleryLayer } from '@/lib/layerGallery/types'
import type { LegendRow } from '@/lib/layerGallery/wms'
import type { PlanLegendEntry, PlanLegendSection } from './planLegendModel'

/** The prefix every gallery map layer id carries on the plan (`planOrder.ts` keeps them over the imagery). */
export const ROAD_GALLERY_PREFIX = 'road-gallery-'

type Legend =
  | { state: 'loading' }
  | { state: 'ready'; rows: readonly LegendRow[]; more: number }
  | { state: 'error'; message: string }

function entry(id: string, row: LegendRow): PlanLegendEntry {
  const s = row.swatch
  switch (s.kind) {
    case 'area':
      return { id, label: row.label, color: s.fill, shape: 'area' }
    case 'outline':
      return { id, label: row.label, color: s.stroke, shape: 'square' }
    case 'line':
      return { id, label: row.label, color: s.stroke, shape: 'line' }
    case 'point':
      return { id, label: row.label, color: s.fill ?? s.stroke ?? '#64748b', shape: 'circle' }
    case 'image':
      // A picture symbol has no single colour: the gallery card draws the picture itself.
      return { id, label: row.label, color: '#94a3b8', shape: 'square' }
  }
}

export function galleryLegendSections(
  shown: ReadonlyArray<{ layer: GalleryLayer; opacity: number }>,
  legends: ReadonlyMap<string, Legend>,
  action?: PlanLegendSection['action'],
): PlanLegendSection[] {
  return shown.map(({ layer, opacity }, i) => {
    const legend = legends.get(layer.id) ?? { state: 'loading' as const }
    const id = `gallery-${layer.id}`
    const status =
      legend.state === 'loading'
        ? 'reading the legend'
        : legend.state === 'error'
          ? 'legend not read'
          : legend.more > 0
            ? `${legend.more} more on the card`
            : ''
    return {
      id,
      title: layer.label,
      description: [`${Math.round(opacity * 100)}%`, layer.licence, status].filter(Boolean).join(' · '),
      ...(action && i === 0 ? { action } : {}),
      entries: legend.state === 'ready' ? legend.rows.map((row, j) => entry(`${id}-${j}`, row)) : [],
    }
  })
}
