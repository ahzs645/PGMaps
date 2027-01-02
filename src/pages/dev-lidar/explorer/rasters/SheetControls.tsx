import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Download, Trash2, Upload } from 'lucide-react'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { LIMITS } from '../../imports/types'
import { ACTION, Interval, ScaleBar, Section, SELECT } from '../DisplayControls'
import { RAMPS, resolveRamp, type Ramp } from '../attributes'
import type { Cloud } from '../cloud'
import { MetricControls, metricPatch } from './OverlayControls'
import { num } from '../viewState'
import { alignedProduct, localRoles, type Frame, type LocalRole, type Product } from './products'
import { colourRange, masked, sheetCsv, toSheet, type Sheet } from './stack'
import { TileDetails, type TileActions } from './TileDetails'
import type { RasterStack } from './useRasterStack'

export function SheetControls({
  sheet,
  frame,
  cloud,
  canopies,
  rasters,
  tileActions,
  onChange,
  onRemove,
}: {
  sheet: Sheet
  frame: Frame
  cloud: Cloud
  canopies: Product[]
  /** With the stack, the tile layer lists its tiles and can select one in the scene. */
  rasters?: RasterStack
  tileActions?: TileActions
  onChange: (patch: Partial<Sheet>) => void
  onRemove: () => void
}) {
  const domain = colourRange(sheet)
  const unit = sheet.tile?.unit ? ' ' + sheet.tile.unit : sheet.metres ? ' m' : ''
  const scale = useMemo(
    () => (domain ? resolveRamp(domain, sheet.ramp, sheet.reverse) : null),
    [domain, sheet.ramp, sheet.reverse],
  )
  const limits = useMemo(() => numericDomain(sheet.values, [0.05, 0.95]), [sheet.values])
  const clipped = useMemo(
    () => (sheet.mask ? sheet.values.reduce((n, v) => (masked(sheet, v) ? n + 1 : n), 0) : 0),
    [sheet],
  )
  const product = sheet.id.startsWith('local-') ? 'local-raster' : sheet.id === 'chm' ? 'canopy-proxy' : sheet.id
  const filename =
    [cloud.id, product, sheet.tile?.key, sheet.model?.toLowerCase().replace(/ /g, '-')].filter(Boolean).join('-') +
    '.csv'
  return (
    <Section
      title="Selected layer"
      action={
        <Button
          variant="outline"
          size="field"
          touchSize="default"
          className={ACTION}
          aria-label="Download selected raster cells as CSV"
          onClick={() => downloadText(sheetCsv(sheet, frame, cloud.id), filename, 'text/csv')}
        >
          <Download /> Cells · CSV
        </Button>
      }
    >
      <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
        <strong className="block break-all text-xs text-foreground">
          {sheet.label} · {sheet.reference}
        </strong>
        <p>{sheet.description}</p>
        <p>
          {sheet.grid?.resolution ?? 1} m · {num(sheet.valid)} valid · {num(sheet.values.length - sheet.valid)} NoData
          {sheet.mask && ' · ' + num(clipped) + ' masked'}
        </p>
      </div>
      <MetricControls cloud={cloud} sheet={sheet} onChange={onChange} />
      {sheet.id === 'chm' && canopies.length > 1 && (
        <label className="block space-y-1 text-[11px]">
          <span>Canopy classification</span>
          <StyledSelect
            className={SELECT + ' w-full'}
            value={sheet.model}
            onChange={(e) => {
              const next = canopies.find((product) => product.model === e.target.value)
              if (next) onChange({ ...next, range: null, mask: false, ramp: sheet.ramp })
            }}
          >
            {canopies.map((product) => (
              <option key={product.model}>{product.model}</option>
            ))}
          </StyledSelect>
        </label>
      )}
      {sheet.id.startsWith('local-') && (
        <Button size="sm" variant="outline" onClick={onRemove}>
          <Trash2 /> Remove local layer
        </Button>
      )}
      {scale && domain && sheet.domain ? (
        <>
          <div className="flex gap-1">
            <StyledSelect
              className={SELECT + ' flex-1'}
              value={sheet.ramp}
              aria-label="Layer palette"
              onChange={(e) => onChange({ ramp: e.target.value as Ramp })}
            >
              {Object.keys(RAMPS).map((ramp) => (
                <option key={ramp}>{ramp}</option>
              ))}
            </StyledSelect>
            <Button
              size="field"
              touchSize="default"
              className={ACTION}
              variant="outline"
              aria-label="Reverse layer palette"
              title="Reverse palette"
              aria-pressed={sheet.reverse}
              onClick={() => onChange({ reverse: !sheet.reverse })}
            >
              <ArrowLeftRight />
            </Button>
          </div>
          <ScaleBar
            domain={domain}
            gradient={scale.gradient}
            format={(v) => num(v, sheet.tile?.precision ?? 4) + unit}
          />
          {sheet.domain[0] !== sheet.domain[1] && (
            <>
              <Interval
                label="Colour limits"
                values={sheet.values}
                unit={unit.trim()}
                domain={sheet.domain}
                value={sheet.range}
                step={sheet.tile ? 10 ** -sheet.tile.precision : sheet.domain[1] - sheet.domain[0] < 2 ? 0.0001 : 0.01}
                onChange={(range) => onChange({ range })}
              />
              <div className="flex items-center gap-1">
                <Button
                  touchSize="default"
                  className={ACTION + ' flex-1'}
                  variant="outline"
                  size="field"
                  disabled={!limits || limits[0] === limits[1]}
                  title={limits && limits[0] === limits[1] ? 'Both percentiles have the same value.' : undefined}
                  onClick={() => onChange({ range: limits })}
                >
                  5th–95th percentiles
                </Button>
                <Button
                  touchSize="default"
                  className={ACTION}
                  variant="outline"
                  size="field"
                  onClick={() => onChange({ range: null })}
                >
                  Full
                </Button>
              </div>
              <ToggleRow
                label="Mask outside colour limits"
                active={sheet.mask}
                tone="teal"
                onClick={() => onChange({ mask: !sheet.mask })}
              />
            </>
          )}
        </>
      ) : (
        <InlineAlert>No matching values. Empty cells stay unmeasured.</InlineAlert>
      )}
      {rasters && sheet.tile && (
        <TileDetails
          cloud={cloud}
          sheet={sheet}
          rasters={rasters}
          actions={tileActions}
          onMetric={(metric) => onChange(metricPatch(cloud, metric, sheet.tile!.mode))}
        />
      )}
    </Section>
  )
}

export function LocalImport({
  frame,
  total,
  onAdd,
  retained,
}: {
  frame: Frame
  total: number
  onAdd: (sheet: Sheet) => void
  retained?: boolean
}) {
  const [role, setRole] = useState<LocalRole>('scalar')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  async function add(input: File) {
    pending.current?.abort()
    const operation = new AbortController()
    pending.current = operation
    setLoading(true)
    setError('')
    try {
      if (!/\.tiff?(\.gz)?$/i.test(input.name)) throw Error('Choose a single-band GeoTIFF.')
      const { fileLayer } = await import('../../imports/files')
      const raster = await fileLayer(input, 'auto', operation.signal)
      if (raster.kind !== 'raster') throw Error('Choose a single-band GeoTIFF.')
      if (!operation.signal.aborted) onAdd(toSheet(alignedProduct(raster, frame, role)))
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to read this GeoTIFF.'
      if (!operation.signal.aborted)
        setError(message.includes('no embedded EPSG CRS') ? 'Use a GeoTIFF with embedded ' + frame.crs + '.' : message)
    } finally {
      if (!operation.signal.aborted) setLoading(false)
    }
  }
  return (
    <details className="border-b px-4 py-3 text-xs">
      <summary className="cursor-pointer font-semibold">Add a local GeoTIFF</summary>
      <div className="mt-3 space-y-2">
        <p className="text-[11px] leading-4 text-muted-foreground">
          Single band · {frame.crs} · north-up 1 m or 0.5 m cells aligned to the plot frame. Only the overlapping area
          is shown.{' '}
          {retained
            ? 'Local layers stay in memory until you close or switch plots. View codes omit them.'
            : 'Local files stay in this view until you leave it.'}
        </p>
        <StyledSelect
          className={SELECT + ' w-full'}
          aria-label="GeoTIFF value reference"
          value={role}
          disabled={loading}
          onChange={(e) => setRole(e.target.value as LocalRole)}
        >
          {Object.entries(localRoles).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </StyledSelect>
        <input
          type="file"
          ref={file}
          accept=".tif,.tiff,.gz"
          hidden
          aria-label="Local GeoTIFF"
          onChange={(e) => {
            const next = e.target.files?.[0]
            e.target.value = ''
            if (next) void add(next)
          }}
        />
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION + ' w-full'}
          disabled={loading || total >= LIMITS.layers}
          onClick={() => file.current?.click()}
        >
          <Upload /> {loading ? 'Reading GeoTIFF…' : 'Choose GeoTIFF'}
        </Button>
        {loading && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              pending.current?.abort()
              setLoading(false)
            }}
          >
            Cancel
          </Button>
        )}
        {total >= LIMITS.layers && <InlineAlert>Remove a local layer before importing another.</InlineAlert>}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </div>
    </details>
  )
}
