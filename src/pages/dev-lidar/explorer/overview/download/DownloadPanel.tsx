import { ArrowUpRight, Camera, Download, FileJson, Grid2X2, Table2, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { KeyValueRows } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import type { ExplorerView } from '../../ExplorerViews'
import { downloadPairs } from '../../TileWorkbench'
import { SURFACES } from '../../sceneData'
import type { SceneController } from '../../useScene'
import { num } from '../../viewState'
import { LICENSE, REVELSTOKE, SOURCE, isRevelstoke } from '../related/surveys'
import { surveyDetails } from '../surveyDetails'
import { NAZKO_RECORD, NAZKO_SOURCE_PAGE, sourceManifest, type SourceManifest } from './manifest'

interface Props {
  c: SceneController
  onClose: () => void
  open: (view: ExplorerView) => void
  download: (type: 'image' | 'csv') => void
  canCapture?: boolean
}

function ExportRow({
  title,
  note,
  format,
  icon: Icon,
  onClick,
  disabled,
}: {
  title: string
  note: string
  format: 'CSV' | 'PNG' | 'JSON'
  icon: LucideIcon
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <ResultRow
      title={title}
      aria-label={title + ' · ' + format}
      aria-description={note}
      aria-pressed={undefined}
      accent="teal"
      leading={<Icon className="size-4 text-muted-foreground" />}
      meta={note}
      trailing={
        <span className="flex items-center gap-1 text-xs text-teal-700 dark:text-teal-300">
          {format}
          <Download className="size-3.5" />
        </span>
      }
      className="items-center py-2 disabled:cursor-not-allowed disabled:opacity-60 touch:py-2.5"
      disabled={disabled}
      onClick={onClick}
    />
  )
}

function scopeText({ source, loaded }: SourceManifest) {
  if (!loaded.returns) return 'Only the survey description is loaded. Use the public links below for the source files.'
  if (source.format === 'Potree 2') {
    const scope = source.potreeDepth ? 'levels 0–' + source.potreeDepth : 'the root level'
    const withheld = source.withheldInLevels ?? source.withheldInRoot
    return (
      'The source count covers the full octree. Analysis and export use ' +
      scope +
      '.' +
      (withheld ? ' Withheld from this subset · ' + num(withheld) + '.' : '')
    )
  }
  if (source.kind === 'local')
    return (
      'Point format ' +
      source.format +
      ' · ' +
      num(source.withheld ?? 0) +
      ' withheld. ' +
      (loaded.sample ? 'PGMaps drew a repeatable sample from eligible returns.' : 'All eligible returns are loaded.')
    )
  if (source.kind === 'inventory')
    return 'Counts cover this 50 × 50 m inventory core. The regional source tile extends beyond it.'
  if (loaded.detailTile)
    return 'The point sample covers only tile ' + loaded.detailTile + '. The tile table covers the full plot.'
  if (loaded.sample) return 'Loaded points are a sample. Counts and densities depend on which returns were retained.'
  return 'Filtered returns match the active selection before the drawing limit.'
}

function Calculations({ c, data }: { c: SceneController; data: SourceManifest }) {
  const { source, loaded, tileTable } = data
  const local = c.cloud.local
  return (
    <details className="group rounded-lg border px-3 py-2.5">
      <summary className="cursor-pointer text-sm font-medium text-foreground">Loaded fields &amp; calculations</summary>
      <div className="mt-3 space-y-2.5 leading-relaxed text-muted-foreground">
        <KeyValueRows
          variant="divided"
          valueMaxWidth="max-w-[72%]"
          rows={[
            { label: 'Coordinates', value: source.crs + ' · metres' },
            loaded.models.length > 0 && {
              label: local && !local.potree ? 'Labels' : 'Models',
              value: loaded.models.join(' · '),
            },
            { label: 'Point fields', value: loaded.pointFields.join(' · ') },
            loaded.sourceVoxels && {
              label: '3Dtrees counts',
              value: num(loaded.sourceVoxels.occupiedVoxels) + ' occupied voxels · ' + loaded.sourceVoxels.sizeM + ' m',
            },
            ...(loaded.sourceRasters ?? []).map((grid) => ({
              label: grid.source,
              value: grid.width + ' × ' + grid.height + ' · ' + grid.cellM + ' m · ' + num(grid.validCells) + ' valid',
            })),
            !!source.sha256 && {
              label: 'Source SHA-256',
              value: <span className="break-all font-mono text-[11px]">{source.sha256}</span>,
            },
          ]}
        />
        <p>
          {local && !local.normalized
            ? local.potree
              ? 'Height is Z minus the lowest non-withheld Z ' +
                (source.potreeDepth ? 'across the loaded levels' : 'in the octree root') +
                '. Ground slope remains. The point CSV also retains source elevation.'
              : 'Height is Z minus the lowest non-withheld Z. Ground slope remains. The point CSV also retains source elevation.'
            : 'Z is height above terrain. The point CSV keeps negative heights.'}
          {source.kind === 'inventory' &&
            ' Elevations use CGVD2013. Terrain is the cell mean of source elevation minus height.'}
          {source.kind === 'survey' && ' The source supplies no absolute elevation datum.'}
        </p>
        {source.potreeGroundId !== undefined && (
          <p>
            {source.potreeGroundId === -1
              ? 'Zero is a valid segment ID. Only negative IDs are unassigned.'
              : 'Zero and negative segment IDs are unassigned.'}{' '}
            The CSV leaves unassigned segments blank.
          </p>
        )}
        {loaded.sourceRasters && (
          <p>
            Open Raster layers to download each 3Dtrees grid at its native resolution. The DTM measures residuals around
            zero on ground-normalized heights.
          </p>
        )}
        <p>
          Surface statistics use all matching returns before the draw limit. Display voxels count returns from zero up,
          including the lower edge and excluding the upper edge of each band. The cell CSV omits empty cells and those
          below the minimum count.
        </p>
        {loaded.sourceVoxels && (
          <p>
            The separate 3Dtrees count grid includes {num(loaded.sourceVoxels.includedReturns)} returns in bands above
            the DTM. Open Source voxels to export occupied voxels from the full processing run.
          </p>
        )}
        {(!local || local.potree) && loaded.models.length > 0 && (
          <p>Tree IDs belong to one model and plot. Predicted classes require local verification.</p>
        )}
        {c.model.score && (
          <p>
            Segment scores are model outputs. They can exceed one and have no calibrated probability interpretation.
          </p>
        )}
        {tileTable && (
          <p>
            3Dtrees supplied the {tileTable.side} × {tileTable.side} table from a separate full run. Tile coordinates
            mark the southwest corners of {tileTable.sizeM} m squares in {source.crs}. Volume measures occupied voxel
            space and cannot establish timber yield.
          </p>
        )}
        {!local && isRevelstoke(c.cloud.id) && (
          <p>
            Revelstoke’s two acquisitions are separate surveys. Their alignment for measuring change has not been
            validated. {source.dateNote}
          </p>
        )}
      </div>
    </details>
  )
}

function SourceLinks({ source }: Pick<SourceManifest, 'source'>) {
  return (
    <section className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Public source files</h3>
      {source.kind === 'inventory' && source.sourceURL && (
        <ExternalLink href={source.sourceURL}>LiDAR BC · source tile 093G086</ExternalLink>
      )}
      <p className="leading-relaxed text-muted-foreground">
        Liam Irwin published the Revelstoke and Nazko surveys on Zenodo under{' '}
        <ExternalLink href={LICENSE}>CC BY 4.0</ExternalLink>. Downloads from 3Dtrees require sign-in. Separate terms
        apply to processed products.
      </p>
      <div className="space-y-1.5 touch:[&_a]:min-h-9">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <strong className="font-medium">Revelstoke Community Forest</strong>
          <ExternalLink href={SOURCE}>Zenodo · both surveys</ExternalLink>
        </div>
        {Object.values(REVELSTOKE).map((d) => (
          <div key={d.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-muted-foreground">
            <span>
              {d.stage} · {d.date}
            </span>
            <ExternalLink href={d.url}>3Dtrees {d.id}</ExternalLink>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-1.5">
          <strong className="font-medium">Nazko forest</strong>
          <ExternalLink href={NAZKO_SOURCE_PAGE}>Zenodo · Nazko</ExternalLink>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-muted-foreground">
          <span>Beetle disturbance · 5 Oct 2024</span>
          <ExternalLink href={NAZKO_RECORD}>3Dtrees 3794</ExternalLink>
        </div>
      </div>
    </section>
  )
}

export function DownloadPanel({ c, onClose, open, download, canCapture = true }: Props) {
  const { cloud, s, geometry } = c
  const data = sourceManifest(c)
  const { source, loaded, selection, csv, tileTable } = data
  const rowCount = num(csv.records) + (csv.records === 1 ? ' row' : ' rows')
  const csvNote = csv.grid
    ? rowCount +
      ' · ' +
      num(csv.grid.sizeM, 3) +
      ' m · ' +
      SURFACES[csv.grid.field] +
      ' · ≥ ' +
      num(csv.grid.minimumReturns) +
      (csv.grid.minimumReturns === 1 ? ' return' : ' returns')
    : rowCount +
      (cloud.crs ? ' with projected coordinates' : ' with local coordinates') +
      (loaded.activeModel ? ' · ' + loaded.activeModel : '')
  const views: [ExplorerView, string][] = [
    ['points', 'Points'],
    ['surface', 'Surface'],
    ['voxels', loaded.sourceVoxels ? 'Sample voxels' : 'Voxels'],
    ['section', 'Cross-section'],
  ]
  if (!cloud.local && cloud.id !== 'local' && !cloud.detailTile) {
    views.push(['rasters', 'Raster layers'])
    if (cloud.models.length >= 2 && surveyDetails(cloud).processingSteps) views.push(['methods', 'Processing steps'])
  }
  if (tileTable) views.push(['tiles', 'Tiles'])
  if (loaded.sourceVoxels) views.push(['counts', 'Source voxels'])
  return (
    <PanelDialog
      title="Data & export"
      subtitle={source.title + (source.date ? ' · ' + source.date : '') + ' · ' + source.crs}
      size="md"
      onClose={onClose}
      onOpenEffect={() => undefined}
      bodyClassName="space-y-3 text-xs"
    >
      <div className="space-y-2">
        <StatGroup
          className="rounded-lg bg-muted px-1 py-2"
          items={[
            { label: 'Source', value: num(source.returns), valueClassName: 'text-sm sm:text-base' },
            { label: 'Loaded', value: num(loaded.returns), valueClassName: 'text-sm sm:text-base' },
            {
              label: 'Filtered',
              value: num(selection.matchingReturns),
              valueClassName: 'text-sm text-teal-700 dark:text-teal-300 sm:text-base',
            },
          ]}
        />
        <p className="leading-relaxed text-muted-foreground">{scopeText(data)}</p>
      </div>
      <div className="divide-y overflow-hidden rounded-lg border" role="group" aria-label="Download files">
        {loaded.returns > 0 && (
          <ExportRow
            title={csv.grid ? 'Displayed cells' : 'Filtered returns'}
            note={csv.records ? csvNote : 'No matching rows. Adjust the filters to export data.'}
            format="CSV"
            icon={Table2}
            disabled={!csv.records}
            onClick={() => download('csv')}
          />
        )}
        {canCapture && loaded.returns > 0 && s.mode !== 'tiles' && geometry && (
          <ExportRow
            title="Scene image"
            note={
              num(geometry.indices.length) +
              (csv.grid ? ' cells' : ' displayed points') +
              (s.ghost && !csv.grid ? ' including context' : '')
            }
            format="PNG"
            icon={Camera}
            onClick={() => download('image')}
            disabled={!geometry.indices.length}
          />
        )}
        {tileTable && cloud.tiles && (
          <ExportRow
            title="All tile metrics"
            note={num(tileTable.tiles) + ' tiles · ' + num(tileTable.metrics) + ' metrics · both models · full run'}
            format="CSV"
            icon={Grid2X2}
            onClick={() => downloadPairs(cloud.tiles!, cloud)}
          />
        )}
        <ExportRow
          title="Source manifest"
          note="Attribution, fields, counts and export settings. No point coordinates."
          format="JSON"
          icon={FileJson}
          onClick={() => downloadText(JSON.stringify(data, null, 2), 'lidar-manifest.json', 'application/json')}
        />
      </div>
      {loaded.returns > 0 && <Calculations c={c} data={data} />}
      {loaded.returns > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Explore the data</h3>
          <div className="flex flex-wrap gap-1.5">
            {views
              .filter(([id]) => id !== s.mode)
              .map(([id, label]) => (
                <Button
                  key={id}
                  size="field"
                  variant="outline"
                  className="px-2 text-xs"
                  onClick={() => {
                    onClose()
                    open(id)
                  }}
                >
                  {label}
                  <ArrowUpRight className="size-3" />
                </Button>
              ))}
          </div>
        </section>
      )}
      <SourceLinks source={source} />
    </PanelDialog>
  )
}
