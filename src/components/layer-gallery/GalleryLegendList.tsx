import type { GalleryLayer } from '@/lib/layerGallery/types'
import type { LegendSwatch } from '@/lib/layerGallery/wms'
import { useGalleryLegend } from './useGalleryLegend'

export function GallerySwatch({ swatch }: { swatch: LegendSwatch }) {
  const box = 'inline-block size-3 shrink-0 rounded-sm'
  switch (swatch.kind) {
    case 'area':
      return (
        <span
          aria-hidden="true"
          className={box}
          style={{
            background: swatch.hatch
              ? `repeating-linear-gradient(135deg, ${swatch.fill} 0 1.5px, transparent 1.5px 4px)`
              : swatch.fill,
            border: `1px solid ${swatch.stroke ?? swatch.fill}`,
          }}
        />
      )
    case 'outline':
      return <span aria-hidden="true" className={box} style={{ border: `1.5px solid ${swatch.stroke}` }} />
    case 'line':
      return (
        <span aria-hidden="true" className="inline-flex h-3 w-3 shrink-0 items-center">
          <span className="block w-full" style={{ height: swatch.width, background: swatch.stroke }} />
        </span>
      )
    case 'point':
      return (
        <span
          aria-hidden="true"
          className="inline-block size-2.5 shrink-0 rounded-full"
          style={{ background: swatch.fill ?? 'transparent', border: `1px solid ${swatch.stroke ?? swatch.fill}` }}
        />
      )
    case 'image':
      return <img alt="" src={swatch.url} className="size-3.5 shrink-0 object-contain" />
  }
}

/** A layer's legend in one style, all of it or the first `limit` rows. */
export function GalleryLegendList({
  layer,
  style,
  limit = Infinity,
}: {
  layer: GalleryLayer
  style: string
  limit?: number
}) {
  const legend = useGalleryLegend(layer, style, true)
  if (legend.state === 'loading') return <p className="text-muted-foreground">Reading the legend…</p>
  if (legend.state === 'error') return <p className="text-muted-foreground">{legend.message}</p>
  const more = legend.more + Math.max(0, legend.rows.length - limit)
  return (
    <ul className="space-y-0.5" aria-label={`${layer.label} legend`}>
      {legend.rows.slice(0, limit).map((row, i) => (
        <li key={i} className="flex items-center gap-1.5">
          <GallerySwatch swatch={row.swatch} />
          <span className="min-w-0 truncate" title={row.label}>
            {row.label}
          </span>
        </li>
      ))}
      {more > 0 && <li className="text-muted-foreground">and {more} more</li>}
    </ul>
  )
}
