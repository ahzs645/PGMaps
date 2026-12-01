import { useMemo, useState } from 'react'
import { Download, PenLine, Upload, X } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import type { MapSketchController } from '@/components/ui/map-sketch'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { StyledSelect } from '@/components/ui/styled-select'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { DEFAULT_LOCALE } from '@/lib/format'
import { GEO_FILE_ACCEPT, GEO_FILE_FORMATS } from '@/lib/geoFileImport'
import {
  formatBytes,
  productById,
  storedFile,
  type LidarBcProduct,
  type LidarBcProductId,
} from '@/lib/lidar/bcLidarIndex'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'
import { MEASURE_MAX_FILES, SAMPLE_COLOURS, SAMPLE } from '@/lib/lidar/demFileCoverage'
import type { TileCoverage, TileVerdict } from '@/lib/lidar/lidarBcAreaCoverage'
import {
  pickedBytes,
  pickedCsv,
  pickedGeoJson,
  pickedLinks,
  type AreaChoice,
  type PickedTile,
} from '@/lib/lidar/lidarBcSelection'
import { cn } from '@/lib/utils'
import type { AreaState, useDemMeasure } from './useLidarBcArea'

export const VERDICT_COLOURS: Record<TileVerdict, string> = {
  listed: '#0284c7',
  covered: '#059669',
  partial: '#d97706',
  'likely-empty': '#dc2626',
  unknown: '#94a3b8',
}
export const PICKED_COLOUR = '#7c3aed'
export const AREA_COLOUR = '#0f172a'

const percent = (share: number) => {
  const value = share * 100
  if (value > 0 && value < 0.01) return '<0.01%'
  if (value < 100 && value > 99.9) return '>99.9%'
  const digits = value < 1 ? 2 : value < 10 ? 1 : 0
  return `${value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: digits })}%`
}
export const formatShare = percent
const hectares = (m2: number) =>
  `${(m2 / 10_000).toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: m2 < 100_000 ? 1 : 0 })} ha`
const productName = (product: LidarBcProduct) => `${product.label} · ${product.grid}`

/** What a tile's verdict means for the reader, in a few words. */
export function verdictText(row: Pick<TileCoverage, 'verdict' | 'withPointClouds'>): string {
  switch (row.verdict) {
    case 'listed':
      return 'Point cloud'
    case 'covered':
      return 'Has data throughout'
    case 'partial':
      return `Data in at most ${percent(row.withPointClouds ?? 0)}`
    case 'likely-empty':
      return 'Likely empty here'
    default:
      return 'Cannot check'
  }
}

function saveText(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const fileButton = cn(
  buttonVariants({ variant: 'outline', size: 'sm' }),
  'cursor-pointer focus-within:ring-2 focus-within:ring-ring',
)

export interface AreaInput {
  name: string
  choices: AreaChoice[]
  /** Index into `choices`, or -1 for all of them joined. */
  chosen: number
  shape: AreaShape
}

/** Where the area comes from: a block file, a drawn shape, and what is set now. */
export function AreaSource({
  area,
  sketch,
  onFinishDrawing,
  importing,
  importError,
  onImport,
  onChoose,
  onClear,
}: {
  area: AreaInput | null
  sketch: MapSketchController
  onFinishDrawing: () => void
  importing: boolean
  importError: string
  onImport: (file: File) => void
  onChoose: (index: number) => void
  onClear: () => void
}) {
  const drawing = sketch.state.mode === 'drawing'
  return (
    <SidebarSection
      title="Check an area"
      subtitle={area ? undefined : 'What LidarBC has under a block: import its outline or draw it.'}
      actions={
        area ? (
          <TextButton onClick={onClear} aria-label="Clear the area">
            Clear
          </TextButton>
        ) : (
          <InfoTip label="How the area is checked">
            Every product&rsquo;s tiles under the area are read from LidarBC&rsquo;s index and measured against it. A
            listed raster is only a footprint: a 1:20,000 sheet can be empty over most of its square. A DEM or DSM is
            made from its survey&rsquo;s point cloud, so where that survey published no point-cloud tile the raster
            holds no elevations; the page reports the share that can hold them as &ldquo;at most&rdquo;. To know
            exactly, download the files and measure them below.
          </InfoTip>
        )
      }
    >
      {area ? (
        <div className="space-y-2 text-xs">
          <p className="font-medium text-foreground">{area.name}</p>
          {area.choices.length > 1 && (
            <StyledSelect
              aria-label="Polygon to check"
              className="w-full"
              value={String(area.chosen)}
              onValueChange={(value) => onChoose(Number(value))}
              options={[
                { value: '-1', label: `All ${area.choices.length} polygons` },
                ...area.choices.map((choice, i) => ({ value: String(i), label: choice.label })),
              ]}
            />
          )}
        </div>
      ) : drawing ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Click the area&rsquo;s corners on the map. Click the first corner or double-click to finish.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onFinishDrawing} disabled={!sketch.canFinish}>
              Finish
            </Button>
            <Button size="sm" variant="outline" onClick={sketch.undo} disabled={!sketch.canUndo}>
              Undo
            </Button>
            <Button size="sm" variant="ghost" onClick={sketch.clear}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <label className={fileButton} aria-disabled={importing}>
              <Upload aria-hidden="true" />
              {importing ? 'Reading…' : 'Import block…'}
              <input
                aria-label="Import a block outline"
                type="file"
                className="sr-only"
                accept={GEO_FILE_ACCEPT}
                disabled={importing}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) onImport(file)
                }}
              />
            </label>
            <Button size="sm" variant="outline" onClick={() => sketch.start('polygon')}>
              <PenLine aria-hidden="true" />
              Draw on map
            </Button>
          </div>
          <p className="text-2xs text-muted-foreground">{GEO_FILE_FORMATS}. Read in this browser only.</p>
        </div>
      )}
      {importError && (
        <InlineAlert tone="error" className="mt-2">
          {importError}
        </InlineAlert>
      )}
    </SidebarSection>
  )
}

/** What LidarBC has under the area, by product and survey, with the current product's tiles to pick. */
export function AreaResults({
  state,
  product,
  onProduct,
  picked,
  onToggle,
  onPick,
  onFocus,
}: {
  state: AreaState
  product: LidarBcProduct
  onProduct: (id: LidarBcProductId) => void
  picked: ReadonlySet<string>
  onToggle: (row: TileCoverage) => void
  onPick: (rows: TileCoverage[]) => void
  onFocus: (row: TileCoverage) => void
}) {
  const { coverage } = state
  const [allRows, setAllRows] = useState(false)
  const rows = useMemo(
    () =>
      (coverage?.tiles ?? [])
        .filter((t) => t.productId === product.id)
        .sort((a, b) => b.shareOfArea - a.shareOfArea || b.tile.properties.year - a.tile.properties.year),
    [coverage, product.id],
  )
  const shown = allRows ? rows : rows.slice(0, 40)
  const withData = rows.filter((r) => r.verdict !== 'likely-empty')
  const pointClouds = coverage?.products.find((p) => p.productId === 'pointcloud')
  const best = (ids: LidarBcProductId[]) =>
    Math.max(0, ...(coverage?.products.filter((p) => ids.includes(p.productId)).map((p) => p.possibleShare) ?? []))
  return (
    <>
      <SidebarSection
        title="Available in this area"
        subtitle={coverage ? `${hectares(coverage.areaM2)} · read live from LidarBC` : undefined}
        actions={
          <InfoTip label="What these shares mean">
            &ldquo;Listed&rdquo; is the share of the area inside a tile the index lists. &ldquo;Can hold data&rdquo;
            keeps only the part under the same survey&rsquo;s point-cloud tiles: a DEM or DSM has no elevations where
            its survey has no points, so this is an upper bound. On three 2019 floodplain sheets read in full, no square
            without a point-cloud tile held an elevation, and sheet 093i003 had elevations over 0.3% of its area. A
            survey with no point clouds in the index cannot be checked; its rasters count as listed.
          </InfoTip>
        }
      >
        {state.loading && <p className="text-xs text-muted-foreground">Reading LidarBC&rsquo;s index…</p>}
        {state.error && (
          <InlineAlert tone="error">
            {state.error}{' '}
            <button type="button" className="underline" onClick={state.retry}>
              Retry
            </button>
          </InlineAlert>
        )}
        {coverage && (
          <div className="space-y-3">
            <StatGroup
              variant="tiles"
              size="sm"
              aria-label="Share of the area each kind of data can cover"
              items={[
                { label: 'Point clouds', value: percent(pointClouds?.listedShare ?? 0) },
                { label: 'Bare-earth DEM', value: `≤ ${percent(best(['dem2500', 'dem20000']))}` },
                { label: 'Surface model', value: `≤ ${percent(best(['dsm2500', 'dsm10000', 'dsm20000']))}` },
              ]}
            />
            <table className="w-full text-xs tabular-nums" aria-label="Coverage of the area by product">
              <thead className="text-2xs text-muted-foreground">
                <tr>
                  <th className="py-1 text-left font-medium">Product</th>
                  <th className="py-1 pl-2 text-right font-medium">Tiles</th>
                  <th className="py-1 pl-2 text-right font-medium">Listed</th>
                  <th className="py-1 pl-2 text-right font-medium">Can hold data</th>
                </tr>
              </thead>
              <tbody>
                {coverage.products.map((p) => {
                  const item = productById(p.productId)!
                  return (
                    <tr
                      key={p.productId}
                      className={cn(
                        'border-t',
                        p.productId === product.id && 'bg-accent/60',
                        !p.tiles && 'text-muted-foreground',
                      )}
                    >
                      <td className="py-1 pr-1">
                        <button
                          type="button"
                          className="text-left hover:underline"
                          onClick={() => onProduct(p.productId)}
                        >
                          {productName(item)}
                        </button>
                      </td>
                      <td className="py-1 pl-2 text-right">
                        {p.tiles.toLocaleString(DEFAULT_LOCALE)}
                        {p.truncated ? '+' : ''}
                      </td>
                      <td className="py-1 pl-2 text-right">{p.tiles ? percent(p.listedShare) : '–'}</td>
                      <td className="py-1 pl-2 text-right">
                        {!p.tiles
                          ? '–'
                          : p.productId === 'pointcloud'
                            ? percent(p.possibleShare)
                            : `≤ ${percent(p.possibleShare)}${p.uncheckedShare > 0 ? '*' : ''}`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {coverage.products.some((p) => p.uncheckedShare > 0) && (
              <p className="text-2xs text-muted-foreground">
                * Includes rasters from surveys with no point clouds in the index, which cannot be checked.
              </p>
            )}
            {coverage.products.some((p) => p.truncated) && (
              <InlineAlert tone="warning">
                The area lists too many tiles to read them all; choose a smaller area.
              </InlineAlert>
            )}
            {coverage.surveys.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Surveys</p>
                {coverage.surveys.map((s) => (
                  <div key={s.key} className="rounded border px-2 py-1.5 text-xs">
                    <p className="font-medium text-foreground">
                      {s.year} · {s.project || 'Project not stated'}
                    </p>
                    <p className="text-muted-foreground">
                      {s.checkable
                        ? `Point clouds cover ${percent(s.pointCloudShare)} of the area.`
                        : 'No point clouds in the index: where its rasters hold elevations cannot be checked.'}
                    </p>
                    <p className="text-muted-foreground">
                      {s.products
                        .map((p) => {
                          const item = productById(p.productId)!
                          const can =
                            p.productId === 'pointcloud' || !s.checkable ? '' : `, data ≤ ${percent(p.possibleShare)}`
                          return `${item.label} ${item.grid}: ${p.tiles} listed over ${percent(p.listedShare)}${can}`
                        })
                        .join(' · ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {coverage.tiles.length === 0 && (
              <p className="text-xs text-muted-foreground">LidarBC lists no tiles of any product under this area.</p>
            )}
          </div>
        )}
        <p className="mt-2 text-2xs text-muted-foreground">
          Acquisition status:{' '}
          {state.status == null
            ? state.statusError
              ? 'not read.'
              : '…'
            : state.status.length
              ? state.status.map((s) => `${s.status}${s.year ? ` (${s.year})` : ''}`).join(', ') + '.'
              : 'none mapped here.'}{' '}
          <InfoTip label="About the acquisition status">
            LidarBC&rsquo;s status layer, behind its availability dashboard: planned, flown (&ldquo;Actual
            Acquisition&rdquo;) or available, by year. It is the only public sign of LiDAR flown but not yet published.
            Its owner names it &ldquo;Progress_Dummy_Data&rdquo;, so treat it as a lead to confirm with LidarBC, never a
            promise.
          </InfoTip>
        </p>
      </SidebarSection>
      {coverage && (
        <SidebarSection
          title={`${productName(product)} under the area`}
          subtitle={
            rows.length
              ? `${rows.length} ${rows.length === 1 ? 'tile' : 'tiles'} · click a row or a tile to select it`
              : 'None listed'
          }
          actions={
            withData.length > 0 ? (
              <TextButton onClick={() => onPick(withData)}>
                Select {withData.length === rows.length ? 'all' : `${withData.length} with data`}
              </TextButton>
            ) : undefined
          }
        >
          {rows.length > 0 && (
            <ul className="space-y-1" aria-label={`${product.label} tiles under the area`}>
              {shown.map((row) => {
                const isPicked = picked.has(row.id)
                return (
                  <li key={row.id} className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={isPicked}
                      onChange={() => onToggle(row)}
                      aria-label={`Select tile ${row.tile.properties.maptile} (${row.tile.properties.year})`}
                    />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onFocus(row)}>
                      <span className="font-medium text-foreground">{row.tile.properties.maptile}</span>{' '}
                      <span className="text-muted-foreground">
                        {row.tile.properties.year} · {percent(row.shareOfArea)} of the area
                      </span>
                      <span className="flex items-center gap-1">
                        <span
                          aria-hidden="true"
                          className="inline-block size-2 rounded-full"
                          style={{ background: VERDICT_COLOURS[row.verdict] }}
                        />
                        <span className="text-muted-foreground">{verdictText(row)}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {rows.length > shown.length && (
            <TextButton className="mt-1" onClick={() => setAllRows(true)}>
              Show all {rows.length}
            </TextButton>
          )}
        </SidebarSection>
      )}
    </>
  )
}

/** Measures downloaded GeoTIFFs over the area: the exact share with elevations. */
export function MeasureFiles({
  measure,
  shown,
  onShown,
}: {
  measure: ReturnType<typeof useDemMeasure>
  shown: boolean
  onShown: (shown: boolean) => void
}) {
  const { result } = measure
  return (
    <SidebarSection
      title="Measure downloaded files"
      subtitle="The exact share with elevations, from the files themselves"
      actions={
        <InfoTip label="How files are measured">
          LidarBC&rsquo;s files cannot be read by this page from the province (its store sends no CORS headers), so pick
          the DEM or DSM GeoTIFFs you downloaded. Each file is read in place, only the rows the area crosses: a 600 MB
          sheet costs a few megabytes. The area is sampled on a grid at most 1 m apart, up to 250,000 points, and each
          point reads the file&rsquo;s cell under it. Nothing is uploaded.
        </InfoTip>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className={fileButton} aria-disabled={measure.running}>
          <Upload aria-hidden="true" />
          Pick GeoTIFFs…
          <input
            aria-label="Pick downloaded GeoTIFFs to measure"
            type="file"
            className="sr-only"
            multiple
            accept=".tif,.tiff"
            disabled={measure.running}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              measure.run(files)
            }}
          />
        </label>
        {measure.running && (
          <>
            <span className="text-xs text-muted-foreground" role="status">
              Reading… {Math.round(measure.progress * 100)}%
            </span>
            <TextButton onClick={measure.cancel}>Cancel</TextButton>
          </>
        )}
      </div>
      <p className="mt-1 text-2xs text-muted-foreground">Up to {MEASURE_MAX_FILES} files at once.</p>
      {measure.error && (
        <InlineAlert tone="error" className="mt-2">
          {measure.error}
        </InlineAlert>
      )}
      {result && (
        <div className="mt-2 space-y-2" role="status">
          <StatGroup
            variant="tiles"
            size="sm"
            aria-label="Measured coverage of the area"
            items={[
              { label: 'Elevations', value: percent(result.elevationShare), tone: 'success' },
              {
                label: 'Empty in file',
                value: percent(result.emptyShare),
                tone: result.emptyShare > 0 ? 'danger' : 'muted',
              },
              { label: 'No file', value: percent(result.noFileShare), tone: 'muted' },
            ]}
          />
          <p className="text-xs text-foreground">
            Elevations cover {percent(result.elevationShare)} of the area (
            {hectares(result.elevationShare * result.areaM2)}
            {` of ${hectares(result.areaM2)})`}
            {result.emptyShare > 0.001
              ? `; ${percent(result.emptyShare)} lies inside a file with no elevations there`
              : ''}
            .
          </p>
          <ul className="space-y-1 text-xs">
            {result.files.map((file) => (
              <li key={file.name} className="break-all">
                <span className="font-medium">{file.name}</span>{' '}
                <span className={cn('text-muted-foreground', file.error && 'text-destructive')}>
                  {file.error ??
                    (file.extentShare === 0
                      ? 'does not reach the area.'
                      : `elevations over ${percent(file.elevationShare)} of the area (reaches ${percent(file.extentShare)})${file.elevationShare === 0 ? ': empty here.' : '.'}`)}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-2xs text-muted-foreground">
            {result.samples.toLocaleString(DEFAULT_LOCALE)} points{' '}
            {result.spacingM.toFixed(result.spacingM < 10 ? 1 : 0)} m apart.
          </p>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={shown} onChange={(e) => onShown(e.target.checked)} />
            Show on the map
          </label>
          {shown && (
            <div className="flex flex-wrap gap-3 text-2xs text-muted-foreground">
              {(
                [
                  [SAMPLE.elevation, 'Elevations'],
                  [SAMPLE.empty, 'Empty in file'],
                  [SAMPLE.noFile, 'No file'],
                ] as const
              ).map(([state, label]) => (
                <span key={state} className="flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 rounded-sm"
                    style={{ background: `rgb(${SAMPLE_COLOURS[state].slice(0, 3).join(',')})` }}
                  />
                  {label}
                </span>
              ))}
            </div>
          )}
          <TextButton onClick={measure.clear}>Clear</TextButton>
        </div>
      )}
    </SidebarSection>
  )
}

/** The tiles picked on the map or in the lists, to download as links or save as a list. */
export function PickedTiles({
  picked,
  onRemove,
  onClear,
  onFocus,
}: {
  picked: readonly PickedTile[]
  onRemove: (id: string) => void
  onClear: () => void
  onFocus: (tile: PickedTile) => void
}) {
  if (!picked.length) return null
  const { bytes, unmeasured } = pickedBytes(picked)
  const stamp = new Date().toISOString().slice(0, 10)
  return (
    <SidebarSection
      title={`Selected tiles (${picked.length})`}
      subtitle={`≈ ${formatBytes(bytes)}${unmeasured ? ` + ${unmeasured} of unmeasured size` : ''} to download`}
      actions={
        <TextButton onClick={onClear} aria-label="Clear the selected tiles">
          Clear
        </TextButton>
      }
    >
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => saveText(pickedLinks(picked), `lidarbc-links-${stamp}.txt`, 'text/plain')}
        >
          <Download aria-hidden="true" />
          Links (.txt)
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => saveText(pickedCsv(picked), `lidarbc-tiles-${stamp}.csv`, 'text/csv')}
        >
          CSV
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            saveText(JSON.stringify(pickedGeoJson(picked)), `lidarbc-tiles-${stamp}.geojson`, 'application/geo+json')
          }
        >
          Outlines
        </Button>
      </div>
      <p className="mt-1.5 text-2xs text-muted-foreground">
        The province&rsquo;s store lets a browser download each file but not this page fetch them, so the links list
        feeds <code>wget -i</code> or a download manager. Click a tile again to unselect it.
      </p>
      <ul className="mt-2 space-y-1 text-xs" aria-label="Selected tiles">
        {picked.map((p) => {
          const product = productById(p.productId)!
          const file = storedFile(product, p.tile.properties)
          return (
            <li key={p.id} className="flex items-center gap-1.5">
              <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => onFocus(p)}>
                <span className="font-medium">{p.tile.properties.maptile}</span>{' '}
                <span className="text-muted-foreground">
                  {p.tile.properties.year} · {product.label} {product.grid}
                </span>
              </button>
              {file.url && (
                <ExternalLink href={file.url} className="shrink-0" aria-label={`Download ${p.tile.properties.maptile}`}>
                  {file.format}
                </ExternalLink>
              )}
              <button
                type="button"
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent"
                onClick={() => onRemove(p.id)}
                aria-label={`Unselect ${p.tile.properties.maptile}`}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    </SidebarSection>
  )
}
