import { cn } from '@/lib/utils'

/**
 * A legend GeoMet draws for its own style (`GetLegendGraphic`). The picture is dark text on opaque
 * white, so it always sits on a white chip with a margin of its own: against a dark panel the bare
 * picture is a hard-edged white block. The radar's server legend and the forecast's both use it.
 */
export function GeometLegendImage({
  src,
  alt,
  className,
  loading,
  onError,
}: {
  src: string
  alt: string
  /** The height limit, which differs between the map's legend and the sidebar. */
  className?: string
  loading?: 'lazy' | 'eager'
  onError?: () => void
}) {
  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      className={cn('max-w-full rounded-sm bg-white p-1', className)}
      onError={onError}
    />
  )
}
