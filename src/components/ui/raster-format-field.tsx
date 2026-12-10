import { useCallback, useMemo, useState } from 'react'
import { Gauge, HardDrive, Zap } from 'lucide-react'

import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { StyledSelect, type StyledSelectOption } from '@/components/ui/styled-select'
import {
  FORMAT_MEASUREMENTS_SOURCE,
  RASTER_KINDS,
  formatRatings,
  isRasterFormatId,
  recommendedFormat,
  type RasterFormatId,
  type RasterFormatRating,
  type RasterKind,
} from '@/lib/geotiff/tiffFormats'
import { cn } from '@/lib/utils'

/**
 * The format a tool saves its rasters in, remembered in this browser under `pgmaps-raster-format-<tool>`
 * (a convenience only: never in a project or a file). The kind's recommended format until a person
 * picks another.
 */
export function useRasterFormatChoice(tool: string, kind: RasterKind) {
  const key = `pgmaps-raster-format-${tool}`
  const [stored, setStored] = useState<RasterFormatId | null>(() => {
    try {
      const value = localStorage.getItem(key)
      return isRasterFormatId(value) ? value : null
    } catch {
      return null
    }
  })
  const choose = useCallback(
    (id: RasterFormatId) => {
      setStored(id)
      try {
        localStorage.setItem(key, id)
      } catch {
        // Not kept: the choice lasts this visit.
      }
    },
    [key],
  )
  const offered = stored && formatRatings(kind).some((r) => r.id === stored) ? stored : null
  return [offered ?? recommendedFormat(kind), choose] as const
}

/** One to three marks: filled for each one earned. */
function Marks({ count, label }: { count: 1 | 2 | 3; label: string }) {
  return (
    <span
      className="inline-flex items-center"
      role="img"
      aria-label={`${label}: ${count} of 3`}
      title={`${label}: ${count} of 3`}
    >
      {[1, 2, 3].map((i) => (
        <Zap
          key={i}
          aria-hidden="true"
          className={cn('size-3', i <= count ? 'fill-current text-foreground' : 'text-muted-foreground/40')}
        />
      ))}
    </span>
  )
}

/** The share of storage a format saves, as a short bar and its percentage. */
function Saving({ percent }: { percent: number }) {
  const shown = Math.max(0, Math.min(100, percent))
  const text = percent >= 0 ? `${percent}% smaller` : `${-percent}% larger`
  return (
    <span className="inline-flex items-center gap-1" title={`${text} than uncompressed`}>
      <HardDrive aria-hidden="true" className="size-3 text-muted-foreground" />
      <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${shown}%` }} />
      </span>
      <span className="tabular-nums">{text}</span>
    </span>
  )
}

function FormatRow({ rating }: { rating: RasterFormatRating }) {
  return (
    <span className="grid min-w-0 gap-0.5" data-raster-format={rating.id}>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate font-medium">{rating.label}</span>
        {rating.recommended && <span className="rounded-sm bg-primary/10 px-1 text-2xs text-primary">Recommended</span>}
        <span className="ml-auto shrink-0 text-2xs text-muted-foreground">{rating.accuracy}</span>
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-2xs text-muted-foreground">
        <Saving percent={rating.savedPercent} />
        <span className="inline-flex items-center gap-1">
          Save <Marks count={rating.writeSpeed} label="Saving speed" />
        </span>
      </span>
    </span>
  )
}

/**
 * The GeoTIFF format a raster is saved in, chosen for the kind of raster it is: each option shows how
 * much storage it saves and how quickly it saves (measured with the encoders the browser runs,
 * `tiffFormats.ts`), whether every cell is kept exactly, and the recommended one first. The chosen
 * format's details sit under the field. Use it wherever a person saves a raster
 * (`docs/shared-ui.md`, **Raster file formats**).
 */
export function RasterFormatField({
  kind,
  value,
  onChange,
  label = 'File format',
  className,
}: {
  kind: RasterKind
  /** The chosen format, or null for the kind's recommended one. */
  value: RasterFormatId | null
  onChange: (value: RasterFormatId) => void
  label?: string
  className?: string
}) {
  const ratings = useMemo(() => formatRatings(kind), [kind])
  const chosen = ratings.find((r) => r.id === value) ?? ratings.find((r) => r.recommended) ?? ratings[0]
  const options = useMemo<StyledSelectOption[]>(
    () =>
      ratings.map((rating) => ({
        value: rating.id,
        label: <FormatRow rating={rating} />,
        selectedLabel: rating.label,
        searchText: rating.label,
      })),
    [ratings],
  )
  if (!chosen) return null
  return (
    <div className={cn('grid min-w-0 gap-1 text-xs', className)} data-raster-format-field={kind}>
      <span className="flex items-center gap-1 text-muted-foreground">
        {label}
        <InfoTip label="About the file formats">
          Every format here is a GeoTIFF that ArcGIS, QGIS and GDAL open. Sizes and speeds were measured on{' '}
          {FORMAT_MEASUREMENTS_SOURCE}, saved as {RASTER_KINDS[kind].label.toLowerCase()}; a raster with more empty or
          flatter ground saves more. Speeds are this browser's: ArcGIS and QGIS open every format quickly.
        </InfoTip>
      </span>
      <StyledSelect
        aria-label={label}
        value={chosen.id}
        onValueChange={(next) => onChange(next as RasterFormatId)}
        options={options}
        searchable={false}
      />
      <div className={cn(insetBox({ padding: 'sm' }), 'grid min-w-0 gap-1')} data-raster-format-chosen={chosen.id}>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-2xs">
          {chosen.recommended && <span className="rounded-sm bg-primary/10 px-1 text-primary">Recommended</span>}
          <span className="text-muted-foreground">{chosen.accuracy}</span>
          <Saving percent={chosen.savedPercent} />
          <span className="inline-flex items-center gap-1">
            Saving <Marks count={chosen.writeSpeed} label="Saving speed" />
          </span>
          <span className="inline-flex items-center gap-1">
            <Gauge aria-hidden="true" className="size-3 text-muted-foreground" />
            Opening here <Marks count={chosen.readSpeed} label="Opening speed in the browser" />
          </span>
        </span>
        <span className="text-2xs text-muted-foreground">
          {chosen.summary}
          {chosen.newerReaders && ' Needs ArcGIS 10.3 or QGIS with GDAL 2.4 (2018) or newer.'}
        </span>
      </div>
    </div>
  )
}
