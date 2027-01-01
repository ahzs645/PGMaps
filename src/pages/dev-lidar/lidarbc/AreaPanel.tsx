import { useMemo, useState } from 'react'
import { Download, PenLine, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FileButton } from '@/components/ui/file-button'
import { FileDropField } from '@/components/ui/file-drop-field'
import { InfoTip } from '@/components/ui/info-tip'
import { LazToLasButton } from '@/components/ui/laz-to-las-button'
import type { MapSketchController } from '@/components/ui/map-sketch'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { StepSection } from '@/components/ui/step-section'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { downloadText } from '@/lib/download'
import { DEFAULT_LOCALE, formatPercent } from '@/lib/format'
import { GEO_FILE_ACCEPT, GEO_FILE_FORMATS } from '@/lib/geoFileImport'
import {
  formatBytes,
  productById,
  storedFile,
  type LidarBcProduct,
  type LidarBcProductId,
} from '@/lib/lidar/bcLidarIndex'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'
import type { AreaCoverage, TileCoverage, TileVerdict } from '@/lib/lidar/lidarBcAreaCoverage'
import { isPointCloudFile, MEASURE_MAX_FILES, SAMPLE, SAMPLE_COLOURS } from '@/lib/lidar/demFileCoverage'
import { DATA_KINDS, type DataKind, type DownloadOption } from '@/lib/lidar/lidarBcDownloadPlan'
import { pickedBytes, pickedCsv, pickedGeoJson, pickedLinks, type PickedTile } from '@/lib/lidar/lidarBcSelection'
import { cn } from '@/lib/utils'
import type { AreaState, useDemMeasure } from './useLidarBcArea'
import { localDayOf } from '@/lib/localDay'

export const VERDICT_COLOURS: Record<TileVerdict, string> = {
  listed: '#0284c7',
  covered: '#059669',
  partial: '#d97706',
  'likely-empty': '#dc2626',
  unknown: '#94a3b8',
}
export const PICKED_COLOUR = '#7c3aed'
export const AREA_COLOUR = '#0f172a'
/** Files of the chosen download options, outlined on the map. */
export const PLANNED_COLOUR = '#0891b2'

/** A share as a percentage, with two decimals below 1% and the ends marked (`<0.01%`, `>99.9%`). */
export function formatShare(share: number) {
  if (share > 0 && share < 0.0001) return '<0.01%'
  if (share < 1 && share > 0.999) return '>99.9%'
  return formatPercent(share, { maximumFractionDigits: share < 0.01 ? 2 : share < 0.1 ? 1 : 0 })
}
const percent = formatShare
const hectares = (m2: number) =>
  `${(m2 / 10_000).toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: m2 < 100_000 ? 1 : 0 })} ha`
const productName = (product: LidarBcProduct) => `${product.label} · ${product.grid}`
const sizeText = ({ bytes, unmeasured, estimated }: ReturnType<typeof pickedBytes>) =>
  [
    bytes
      ? estimated
        ? `≈ ${formatBytes(bytes)} (${estimated} estimated)`
        : `${formatBytes(bytes)} from catalogue`
      : '',
    unmeasured ? `${unmeasured} of unknown size` : '',
  ]
    .filter(Boolean)
    .join(' + ')
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString(DEFAULT_LOCALE)} ${n === 1 ? one : many}`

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

const TEXT_FILE = { mime: 'text/plain', extension: 'txt', description: 'Download links' }
const CSV_FILE = { mime: 'text/csv', extension: 'csv', description: 'CSV table' }
const GEOJSON_FILE = { mime: 'application/geo+json', extension: 'geojson', description: 'GeoJSON outlines' }

/** Links, CSV and outlines of some tiles; the links file, the one a download manager reads, also by Save as. */
function TileFiles({ tiles, name }: { tiles: readonly PickedTile[]; name: string }) {
  const stamp = localDayOf()
  const files = [
    { label: 'Links (.txt)', type: TEXT_FILE, content: () => pickedLinks(tiles) },
    { label: 'CSV', type: CSV_FILE, content: () => pickedCsv(tiles) },
    { label: 'Outlines', type: GEOJSON_FILE, content: () => JSON.stringify(pickedGeoJson(tiles)) },
  ]
  return (
    <div className="flex flex-wrap items-center gap-2">
      {files.map((file) => (
        <Button
          key={file.label}
          size="sm"
          variant="outline"
          onClick={() => downloadText(file.content(), `${name}-${stamp}.${file.type.extension}`, file.type.mime)}
        >
          <Download aria-hidden="true" />
          {file.label}
        </Button>
      ))}
      <SaveAsButton size="sm" suggestedName={`${name}-${stamp}`} fileType={TEXT_FILE} content={files[0].content}>
        Save links as…
      </SaveAsButton>
    </div>
  )
}

export interface AreaBlock {
  id: string
  name: string
  /** The file it came from, or "Drawn". */
  source: string
  shape: AreaShape
}

/** Step 1: the blocks, from files or drawn, each removable. */
export function BlocksStep({
  blocks,
  areaM2,
  sketch,
  onFinishDrawing,
  importing,
  importError,
  importNote,
  limitNote,
  onImport,
  onRemove,
  onClear,
  onShow,
}: {
  blocks: readonly AreaBlock[]
  areaM2: number | null
  sketch: MapSketchController
  onFinishDrawing: () => void
  importing: boolean
  importError: string
  importNote: string
  limitNote: string
  onImport: (files: File[]) => void
  onRemove: (id: string) => void
  onClear: () => void
  onShow: (block: AreaBlock) => void
}) {
  const drawing = sketch.state.mode === 'drawing'
  return (
    <StepSection
      step={1}
      title="Your blocks"
      status={blocks.length ? 'done' : 'current'}
      summary={
        blocks.length
          ? `${plural(blocks.length, 'block')}${areaM2 ? ` · ${hectares(areaM2)}` : ''}`
          : 'Import or draw the blocks to check'
      }
      defaultOpen
      contentClassName="px-4 pb-4"
    >
      <div className="space-y-2">
        {blocks.length > 0 && (
          <ul aria-label="Blocks" className="divide-y rounded-md border">
            {blocks.map((block) => (
              <li key={block.id} className="flex items-center">
                <ResultRow
                  className="py-2"
                  title={block.name}
                  subtitle={block.source}
                  dotColor={AREA_COLOUR}
                  onClick={() => onShow(block)}
                  aria-label={`Show ${block.name} on the map`}
                />
                <button
                  type="button"
                  className="mr-2 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent"
                  onClick={() => onRemove(block.id)}
                  aria-label={`Remove ${block.name}`}
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {drawing ? (
          <div className="space-y-2 rounded-md border p-2">
            <p className="text-xs text-muted-foreground">
              Click the block&rsquo;s corners on the map. Click the first corner or double-click to finish.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={onFinishDrawing} disabled={!sketch.canFinish}>
                Add block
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
          <>
            <FileDropField
              label="Block files"
              filesLabel={blocks.length ? 'Add more blocks' : 'Import blocks'}
              folderLabel="Add a folder"
              accept={`${GEO_FILE_ACCEPT},.tif,.tiff,.laz,.las`}
              multiple
              disabled={importing}
              dropHint={`Drop a folder as ArcGIS Pro writes it, or files: ${GEO_FILE_FORMATS}. Downloaded GeoTIFFs and LAZ go to step 4. Read in this browser only`}
              inputProps={{ 'aria-label': 'Import block outlines' }}
              onFiles={(files) => onImport(files.map((f) => f.file))}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => sketch.start('polygon')}>
                <PenLine aria-hidden="true" />
                Draw a block
              </Button>
              {blocks.length > 1 && (
                <ConfirmRemoveButton
                  label="Clear all blocks"
                  question={`Remove all ${blocks.length} blocks?`}
                  detail="Drawn blocks cannot be brought back; imported ones can be imported again."
                  onConfirm={onClear}
                >
                  Clear all
                </ConfirmRemoveButton>
              )}
            </div>
          </>
        )}
        {importing && <InlineAlert loading>Reading…</InlineAlert>}
        {importError && <InlineAlert tone="error">{importError}</InlineAlert>}
        {importNote && <p className="text-2xs text-muted-foreground">{importNote}</p>}
        {limitNote && <InlineAlert tone="warning">{limitNote}</InlineAlert>}
      </div>
    </StepSection>
  )
}

/** Step 2: what LidarBC has under the blocks, by product, survey and block, and one product's tiles. */
export function CoverageStep({
  state,
  perBlock,
  product,
  onProduct,
  picked,
  onToggle,
  onPick,
  onYear,
}: {
  state: AreaState
  perBlock: { block: AreaBlock; coverage: AreaCoverage }[]
  product: LidarBcProduct
  onProduct: (id: LidarBcProductId) => void
  picked: ReadonlySet<string>
  onToggle: (row: TileCoverage) => void
  onPick: (rows: TileCoverage[]) => void
  onYear: (year: number) => void
}) {
  const { coverage } = state
  const rows = useMemo(
    () =>
      (coverage?.tiles ?? [])
        .filter((t) => t.productId === product.id)
        .sort((a, b) => b.shareOfArea - a.shareOfArea || b.tile.properties.year - a.tile.properties.year),
    [coverage, product.id],
  )
  const withData = rows.filter((r) => r.verdict !== 'likely-empty')
  // The tile list is virtual: it renders only while both folds are open, never hidden (its rows would
  // measure 0 × 0 and the list would set state without end; docs/shared-ui.md, Result lists).
  const [stepOpen, setStepOpen] = useState(true)
  const [tilesOpen, setTilesOpen] = useState(false)
  const best = (c: AreaCoverage, ids: LidarBcProductId[]) =>
    Math.max(0, ...c.products.filter((p) => ids.includes(p.productId)).map((p) => p.possibleShare))
  const shown = coverage?.products.filter((p) => p.tiles > 0) ?? []
  return (
    <StepSection
      step={2}
      title="What LidarBC has there"
      status={coverage ? 'done' : 'current'}
      open={stepOpen}
      onOpenChange={setStepOpen}
      summary={
        coverage
          ? `Point clouds ${percent(best(coverage, ['pointcloud']))} · DEM ≤ ${percent(best(coverage, ['dem2500', 'dem20000']))}`
          : state.loading
            ? 'Reading LidarBC’s index…'
            : undefined
      }
      contentClassName="px-4 pb-4"
    >
      <p className="mb-3 text-xs text-muted-foreground">
        <InfoTip label="What these shares mean" showLabel>
          &ldquo;Listed&rdquo; is the share of the blocks inside a tile the index lists. &ldquo;Can hold data&rdquo;
          keeps only the part under the same survey&rsquo;s point-cloud tiles. That overlap estimates an upper bound,
          not how much usable elevation the file actually has. In the 2019 floodplain example 093I003, only about 0.07%
          of the mapped sheet and 0.18% of the whole GeoTIFF had elevations. A survey with no point clouds in the index
          cannot be checked; its rasters count as listed.
        </InfoTip>
      </p>
      <ListState loading={state.loading} loadingLabel="Reading LidarBC’s index…" error={state.error || null}>
        {coverage && (
          <div className="space-y-3">
            <StatGroup
              variant="tiles"
              size="sm"
              aria-label="Share of the blocks each kind of data can cover"
              items={[
                { label: 'Point clouds', value: percent(best(coverage, ['pointcloud'])) },
                { label: 'Bare-earth DEM', value: `≤ ${percent(best(coverage, ['dem2500', 'dem20000']))}` },
                {
                  label: 'Surface model',
                  value: `≤ ${percent(best(coverage, ['dsm2500', 'dsm10000', 'dsm20000']))}`,
                },
              ]}
            />
            {shown.length > 0 ? (
              <ShareBars
                aria-label="Each product: listed, and can hold data"
                layout="stacked"
                series={[
                  { label: 'Listed', className: 'bg-slate-400' },
                  { label: 'Data', className: 'bg-emerald-600' },
                ]}
                max={100}
                items={shown.map((p) => ({
                  key: p.productId,
                  label: productName(productById(p.productId)!),
                  values: [p.listedShare * 100, p.possibleShare * 100],
                  display: `${plural(p.tiles, 'tile')} · listed ${percent(p.listedShare)} · data ${p.productId === 'pointcloud' ? '' : '≤ '}${percent(p.possibleShare)}${p.uncheckedShare > 0 ? '*' : ''}`,
                }))}
                selectedKey={product.id}
                onSelect={(key) => key && onProduct(key as LidarBcProductId)}
              />
            ) : (
              <p className="text-xs text-muted-foreground">LidarBC lists no tiles of any product under the blocks.</p>
            )}
            {coverage.products.some((p) => p.uncheckedShare > 0) && (
              <p className="text-2xs text-muted-foreground">
                * Includes rasters from surveys with no point clouds in the index, which cannot be checked.
              </p>
            )}
            {coverage.products.some((p) => p.truncated) && (
              <InlineAlert tone="warning">
                The blocks list too many tiles to read them all; check fewer at once.
              </InlineAlert>
            )}
            {perBlock.length > 1 && (
              <KeyValueRows
                variant="divided"
                size="sm"
                rows={perBlock.map(({ block, coverage: c }) => ({
                  label: block.name,
                  value: `PC ${percent(best(c, ['pointcloud']))} · DEM ≤ ${percent(best(c, ['dem2500', 'dem20000']))}`,
                }))}
              />
            )}
            {coverage.surveys.length > 0 && (
              <div>
                <ListHeader count={coverage.surveys.length} noun={['survey', 'surveys']} sticky={false} />
                <ul aria-label="Surveys under the blocks" className="divide-y rounded-md border">
                  {coverage.surveys.map((s) => (
                    <li key={s.key}>
                      <ResultRow
                        className="py-2"
                        title={`${s.year} · ${s.project || 'Project not stated'}`}
                        subtitle={
                          s.checkable
                            ? `Point clouds over ${percent(s.pointCloudShare)} of the blocks`
                            : 'No point clouds in the index: cannot be checked'
                        }
                        meta={s.products
                          .map((p) => {
                            const item = productById(p.productId)!
                            return `${item.label} ${item.grid}: ${p.tiles}`
                          })
                          .join(' · ')}
                        onClick={() => onYear(s.year)}
                        aria-label={`Show ${s.year} tiles only`}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </ListState>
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
      {coverage && rows.length > 0 && (
        <DisclosureRow
          className="mt-3"
          title={`${productName(product)} tiles (${rows.length.toLocaleString(DEFAULT_LOCALE)})`}
          summary={`${withData.length.toLocaleString(DEFAULT_LOCALE)} can hold data · click one to select it`}
          open={tilesOpen}
          onOpenChange={setTilesOpen}
          actions={
            withData.length > 0 ? (
              <TextButton onClick={() => onPick(withData)}>
                Select {withData.length === rows.length ? 'all' : `${withData.length} with data`}
              </TextButton>
            ) : undefined
          }
        >
          {tilesOpen && stepOpen && (
            <VirtualResultList
              items={rows}
              getKey={(row) => row.id}
              estimateSize={56}
              label={`${product.label} tiles under the blocks`}
            >
              {(row) => (
                <ResultRow
                  className="py-2"
                  title={`${row.tile.properties.maptile} · ${row.tile.properties.year}`}
                  subtitle={verdictText(row)}
                  dotColor={VERDICT_COLOURS[row.verdict]}
                  trailing={percent(row.shareOfArea)}
                  selected={picked.has(row.id)}
                  accent="violet"
                  onClick={() => onToggle(row)}
                  aria-label={`${picked.has(row.id) ? 'Unselect' : 'Select'} tile ${row.tile.properties.maptile} (${row.tile.properties.year})`}
                />
              )}
            </VirtualResultList>
          )}
        </DisclosureRow>
      )}
    </StepSection>
  )
}

/** Step 3: choose among the ways to get one kind of data, then the files to download. */
export function DownloadStep({
  sizes,
  ready,
  kind,
  onKind,
  options,
  chosen,
  onChoose,
  onPickFiles,
}: {
  sizes: ReadonlyMap<string, number>
  ready: boolean
  kind: DataKind
  onKind: (kind: DataKind) => void
  options: DownloadOption[]
  chosen: ReadonlySet<string>
  onChoose: (id: string) => void
  onPickFiles: (tiles: PickedTile[]) => void
}) {
  const files = useMemo(() => {
    const seen = new Map<string, PickedTile & { gainShare: number }>()
    for (const option of options)
      if (chosen.has(option.id))
        for (const f of option.files)
          if (!seen.has(f.row.id))
            seen.set(f.row.id, { id: f.row.id, productId: f.row.productId, tile: f.row.tile, gainShare: f.gainShare })
    return [...seen.values()]
  }, [options, chosen])
  const size = pickedBytes(files, sizes)
  const label = DATA_KINDS.find((k) => k.id === kind)!.label
  return (
    <StepSection
      step={3}
      title="Choose what to download"
      status={!ready ? 'todo' : files.length ? 'done' : 'current'}
      summary={
        ready
          ? `${label}: ${plural(files.length, 'file')}${files.length ? ` · ${sizeText(size)}` : ''}`
          : 'After the check'
      }
      defaultOpen
      contentClassName="px-4 pb-4"
    >
      <p className="mb-3 text-xs text-muted-foreground">
        <InfoTip label="How the options are made" showLabel>
          Each option is one survey&rsquo;s files on one grid. The recommended one takes the newest survey first and,
          within it, the finest grid (a 6.5 MB 1:2,500 DEM tile before a 600 MB 1:20,000 sheet over the same ground),
          and adds an older file only for ground the newer ones leave. Files likely empty under your blocks are left out
          and counted. Sizes come from matching files in the New Graph Environment catalogue (CC BY 4.0). Estimates use
          the product median when an exact size is unavailable.
        </InfoTip>
      </p>
      {!ready ? (
        <p className="text-xs text-muted-foreground">Add a block to see the ways to get its data.</p>
      ) : (
        <div className="space-y-3">
          <SegmentedControl
            label="Kind of data"
            size="sm"
            value={kind}
            options={DATA_KINDS.map((k) => ({ value: k.id, label: k.label }))}
            onChange={onKind}
          />
          {options.length === 0 ? (
            <p className="text-xs text-muted-foreground">LidarBC lists no {label.toLowerCase()} under your blocks.</p>
          ) : (
            <ul aria-label={`Ways to get the ${label.toLowerCase()}`} className="divide-y rounded-md border">
              {options.map((option) => {
                const grids = option.productIds.map((id) => productById(id)!)
                const empty = option.emptySkipped.length
                const slivers = option.sliverSkipped.length
                const left = [
                  empty ? plural(empty, 'likely empty file') : '',
                  slivers ? `${plural(slivers, 'file')} reaching under 0.1%` : '',
                ].filter(Boolean)
                return (
                  <li key={option.id}>
                    <ResultRow
                      className="py-2"
                      title={
                        option.id === 'best'
                          ? 'Recommended: newest first'
                          : `${option.recommended ? 'Recommended: ' : ''}${option.years[0]} · ${option.project || 'Project not stated'}`
                      }
                      subtitle={`${grids.map((g) => `${g.grid} ${g.format}`).join(' + ')} · ${option.detail}${option.id === 'best' ? ` · ${option.years.join(', ')}` : ''}`}
                      meta={
                        option.files.length
                          ? `${plural(option.files.length, 'file')} · ${sizeText(
                              pickedBytes(
                                option.files.map((f) => f.row),
                                sizes,
                              ),
                            )}${left.length ? ` · left out: ${left.join(', ')}` : ''}`
                          : `Listed over ${percent(option.listedShare)}, but ${empty ? 'likely empty there' : 'reaching only a sliver'}: nothing to download`
                      }
                      trailing={
                        option.files.length
                          ? `${kind === 'pointcloud' ? '' : '≤ '}${percent(option.coveredShare)}`
                          : '–'
                      }
                      selected={chosen.has(option.id)}
                      accent="cyan"
                      disabled={!option.files.length}
                      onClick={() => onChoose(option.id)}
                    />
                  </li>
                )
              })}
            </ul>
          )}
          {files.length > 0 && (
            <div className="space-y-2">
              <ListHeader
                count={files.length}
                noun={['file to download', 'files to download']}
                sticky={false}
                aside={<span className="text-2xs">{sizeText(size)}</span>}
              />
              <ul aria-label="Files to download" className="max-h-72 space-y-1 overflow-y-auto text-xs">
                {files.map((f) => {
                  const product = productById(f.productId)!
                  const file = storedFile(product, f.tile.properties)
                  const exact = sizes.get(file.url ?? '')
                  return (
                    <li key={f.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{f.tile.properties.maptile}</span>{' '}
                        <span className="text-muted-foreground">
                          {f.tile.properties.year} · {product.grid} {file.format}
                          {exact
                            ? ` · ${formatBytes(exact)}`
                            : product.medianBytes
                              ? ` · ~${formatBytes(product.medianBytes)}`
                              : ''}{' '}
                          · adds {percent(f.gainShare)}
                        </span>
                      </span>
                      {file.url && (
                        <Button asChild size="sm" variant="outline">
                          <a href={file.url} download aria-label={`Download ${f.tile.properties.maptile}`}>
                            <Download aria-hidden="true" />
                            {file.format}
                          </a>
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <TextButton onClick={() => onPickFiles(files)}>Add these to the selection</TextButton>
              </div>
              <TileFiles tiles={files} name={`lidarbc-${kind}`} />
              <p className="text-2xs text-muted-foreground">
                The province&rsquo;s store lets a browser download each file but not this page fetch them: download them
                one by one, or hand the links file to <code>wget -i</code> or a download manager. Then check the
                downloaded files in step 4.
              </p>
            </div>
          )}
        </div>
      )}
    </StepSection>
  )
}

/** Step 4: check raster elevations and estimate point-cloud return coverage over the blocks. */
export function MeasureStep({
  ready,
  measure,
  shown,
  onShown,
}: {
  ready: boolean
  measure: ReturnType<typeof useDemMeasure>
  shown: boolean
  onShown: (shown: boolean) => void
}) {
  const { result } = measure
  const lazFiles = measure.files.filter((file) => /\.laz$/i.test(file.name))
  const pointClouds = result?.files.some((file) => !file.error && isPointCloudFile(file.name))
  const rasters = result?.files.some((file) => !file.error && !isPointCloudFile(file.name))
  const coverageLabel = pointClouds
    ? rasters
      ? 'Elevation or return coverage'
      : 'Estimated return coverage'
    : 'Elevations'
  const gapLabel = pointClouds ? 'No data detected here' : 'No elevations here'
  return (
    <StepSection
      step={4}
      title="Check the downloaded files"
      status={!ready ? 'todo' : result ? 'done' : 'current'}
      summary={result ? `${coverageLabel}: ${percent(result.elevationShare)}` : 'Check coverage within the blocks'}
      defaultOpen={false}
      contentClassName="px-4 pb-4"
    >
      <p className="mb-3 text-xs text-muted-foreground">
        <InfoTip label="How files are measured" showLabel>
          LidarBC&rsquo;s files cannot be read by this page from the province (its store sends no CORS headers), so pick
          the GeoTIFFs or point clouds you downloaded. For GeoTIFFs, each file is read in place, only the rows the
          blocks cross: a 600 MB sheet costs a few megabytes. The blocks are sampled on a grid starting at 1 m spacing,
          up to 250,000 points, and each point reads the file&rsquo;s cell under it (or one within a point&rsquo;s
          spacing of it, for a large area). For LAS and LAZ, every return contributes to a grid of 2 m cells, wider for
          files spanning over 4 km. The check samples that grid inside the blocks. Nothing is uploaded.
        </InfoTip>
      </p>
      {!ready ? (
        <p className="text-xs text-muted-foreground">Add a block first.</p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <FileButton
              label="Pick GeoTIFFs, LAZ or LAS…"
              accept=".tif,.tiff,.laz,.las"
              multiple
              disabled={measure.running}
              inputProps={{ 'aria-label': 'Pick downloaded files to measure' }}
              onFiles={(files) => measure.run(files)}
            >
              Pick GeoTIFFs, LAZ or LAS…
            </FileButton>
            {measure.running && <TextButton onClick={measure.cancel}>Cancel</TextButton>}
          </div>
          <p className="text-2xs text-muted-foreground">Up to {MEASURE_MAX_FILES} files at once.</p>
          {measure.running && (
            <InlineAlert loading>
              Reading file {Math.min(measure.files.length, 1 + Math.floor(measure.progress * measure.files.length))} of{' '}
              {measure.files.length} · {Math.min(99, Math.floor(measure.progress * 100))}%
            </InlineAlert>
          )}
          {measure.error && <InlineAlert tone="error">{measure.error}</InlineAlert>}
          {lazFiles.length > 0 && (
            <div className="space-y-1">
              <p className="text-2xs text-muted-foreground">
                For software that reads LAS only, save a point cloud uncompressed. A tile is 3–5 GB as LAS; Chrome and
                Edge write it straight to disk.
              </p>
              <ul className="space-y-1 text-xs" aria-label="Point clouds to save as LAS">
                {lazFiles.map((file) => (
                  <li key={`${file.name}:${file.size}`} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate" title={file.name}>
                      {file.name}
                    </span>
                    <LazToLasButton file={file} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result && (
            <div className="space-y-2" role="status">
              <StatGroup
                variant="tiles"
                size="sm"
                aria-label="Coverage of the blocks"
                items={[
                  { label: coverageLabel, value: percent(result.elevationShare), tone: 'success' },
                  {
                    label: gapLabel,
                    value: percent(result.emptyShare),
                    tone: result.emptyShare > 0 ? 'danger' : 'muted',
                  },
                  { label: 'No readable file here', value: percent(result.noFileShare), tone: 'muted' },
                ]}
              />
              <p className="text-xs text-foreground">
                {coverageLabel}: {percent(result.elevationShare)} of the blocks (
                {hectares(result.elevationShare * result.areaM2)}
                {` of ${hectares(result.areaM2)})`}
                {result.emptyShare > 0.001
                  ? `; ${percent(result.emptyShare)} lies within file bounds with no ${pointClouds ? 'data detected' : 'elevations'}`
                  : ''}
                .
              </p>
              {pointClouds && (
                <p className="text-2xs text-muted-foreground">
                  Return coverage samples cells containing any return. Block samples are {result.spacingM.toFixed(1)} m
                  apart. It includes vegetation and other non-ground returns. Gaps between samples can be missed.
                </p>
              )}
              <KeyValueRows
                variant="divided"
                size="sm"
                rows={result.files.map((file) => ({
                  label: <span className="break-all">{file.name}</span>,
                  value: (
                    <span className={cn(file.error && 'text-destructive')}>
                      {file.error ??
                        (file.extentShare === 0
                          ? 'Does not reach the blocks'
                          : file.elevationShare === 0
                            ? isPointCloudFile(file.name)
                              ? 'No returns at the sampled locations'
                              : 'No elevations here'
                            : `${percent(file.elevationShare)} ${isPointCloudFile(file.name) ? `estimated return coverage${file.cellM ? ' at ' + file.cellM + ' m' : ''}` : 'elevation coverage'} (bounds reach ${percent(file.extentShare)})`)}
                    </span>
                  ),
                }))}
              />
              <p className="text-2xs text-muted-foreground">
                {result.samples.toLocaleString(DEFAULT_LOCALE)} area samples{' '}
                {result.spacingM.toFixed(result.spacingM < 10 ? 1 : 0)} m apart.
              </p>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={shown} onChange={(e) => onShown(e.target.checked)} />
                Show on the map
              </label>
              {shown && <MeasuredLegend coverageLabel={coverageLabel} gapLabel={gapLabel} />}
              <TextButton onClick={measure.clear}>Clear</TextButton>
            </div>
          )}
        </div>
      )}
    </StepSection>
  )
}

function MeasuredLegend({ coverageLabel, gapLabel }: { coverageLabel: string; gapLabel: string }) {
  return (
    <div className="flex flex-wrap gap-3 text-2xs text-muted-foreground">
      {(
        [
          [SAMPLE.elevation, coverageLabel],
          [SAMPLE.empty, gapLabel],
          [SAMPLE.noFile, 'No readable file here'],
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
  )
}

/** The tiles picked on the map or in the lists, to download as links or save as a list. */
export function PickedTiles({
  sizes,
  picked,
  onRemove,
  onClear,
  onFocus,
}: {
  sizes: ReadonlyMap<string, number>
  picked: readonly PickedTile[]
  onRemove: (id: string) => void
  onClear: () => void
  onFocus: (tile: PickedTile) => void
}) {
  if (!picked.length) return null
  const size = pickedBytes(picked, sizes)
  return (
    <SidebarSection
      title={`Selected tiles (${picked.length})`}
      subtitle={`${sizeText(size)} to download · click a tile again to unselect it`}
      actions={
        <TextButton onClick={onClear} aria-label="Clear the selected tiles">
          Clear
        </TextButton>
      }
    >
      <TileFiles tiles={picked} name="lidarbc-tiles" />
      <ul className="mt-2 divide-y rounded-md border" aria-label="Selected tiles">
        {picked.map((p) => {
          const product = productById(p.productId)!
          const file = storedFile(product, p.tile.properties)
          return (
            <li key={p.id} className="flex items-center gap-1 pr-2">
              <ResultRow
                className="py-1.5"
                title={`${p.tile.properties.maptile} · ${p.tile.properties.year}`}
                subtitle={`${product.label} ${product.grid}`}
                dotColor={PICKED_COLOUR}
                onClick={() => onFocus(p)}
              />
              {file.url && (
                <ExternalLink
                  href={file.url}
                  className="shrink-0 text-xs"
                  aria-label={`Download ${p.tile.properties.maptile}`}
                >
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
