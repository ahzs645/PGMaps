/**
 * Takes the contours of the map's view, or the ground itself, out to a GIS. Opened from the Basemap
 * button (`map-ground-elevation.tsx`).
 */
import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { downloadBlob } from '@/lib/download'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { exportSpacings, planExport, type ExportSource } from '@/lib/groundElevation/groundExport'
import { contourSteps } from '@/lib/groundElevation/groundTile'
import { exportGround } from '@/lib/groundElevation/groundTiles'
import { lidarShare, useGround, type GroundView } from '@/components/ui/map-ground-elevation'

const FORMATS = [
  { value: 'gpkg', label: 'GeoPackage' },
  { value: 'shp', label: 'Shapefile' },
] as const
type Format = (typeof FORMATS)[number]['value']
type Job = { done: number; total: number } | { error: string } | null

export function GroundExportDialog({ view, onClose }: { view: GroundView; onClose: () => void }) {
  const ground = useGround()
  const lidar = lidarShare(view) > 0
  const [chosen, setChosen] = useState<ExportSource>(ground.source)
  const source = lidar ? chosen : 'general'
  const plan = planExport(view.bounds, source)
  const spacings = plan ? exportSpacings(plan.z, source) : []
  // Starts on what the map draws now.
  const [every, setEvery] = useState<number>(
    () => contourSteps(view.zoom, lidar && ground.source === 'best', ground.spacing)[0],
  )
  const spacing = spacings.includes(every) ? every : (spacings.find((m) => m >= every) ?? spacings.at(-1))
  const [format, setFormat] = useState<Format>('gpkg')
  const [job, setJob] = useState<Job>(null)
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])

  async function take(what: 'contours' | 'heights') {
    if (!spacing) return
    setJob({ done: 0, total: 0 })
    const reading = exportGround(
      { bounds: view.bounds, source, what: what === 'heights' ? what : { contours: spacing } },
      (done, total) => setJob({ done, total }),
    )
    stop.current = reading.stop
    try {
      const answer = await reading.answer
      const [west, south, east, north] = view.bounds
      const place = `${((south + north) / 2).toFixed(3)}_${((west + east) / 2).toFixed(3)}`
      if ('tiff' in answer) downloadBlob(new Blob([answer.tiff], { type: 'image/tiff' }), `elevation_${place}.tif`)
      else {
        const files = await import('@/lib/groundElevation/groundExportFiles')
        const layer = files.contourLayer(answer.lines, source)
        if (!layer.features.length) throw Error('No contour crosses this view at that spacing. Choose a closer one.')
        const bytes =
          format === 'shp'
            ? files.contourShapefile(layer)
            : files.contourGeoPackage(layer, await (await import('@/lib/browserSqlite')).loadSqlJs())
        downloadBlob(
          new Blob([new Uint8Array(bytes)], {
            type: format === 'shp' ? 'application/zip' : 'application/geopackage+sqlite3',
          }),
          `contours_${spacing}m_${place}.${format === 'shp' ? 'zip' : 'gpkg'}`,
        )
      }
      setJob(null)
    } catch (error) {
      setJob({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  const busy = !!job && !('error' in job)

  return (
    <PanelDialog size="md" title="Export contours" subtitle="The ground in this map view" onClose={onClose}>
      {!plan ? (
        <p className="text-sm text-muted-foreground">This view is too wide to export. Close this and zoom in.</p>
      ) : (
        <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
          {lidar && (
            <section className="space-y-1.5">
              <h3 className="flex items-center gap-1 font-medium">
                Drawn from
                <InfoTip label="About the ground">
                  Mixed is what the map draws: LiDAR where there is any, general elevation around it. Each line says
                  which it came from. In the general part lines stay 10 m or more apart.
                </InfoTip>
              </h3>
              <SegmentedControl
                size="sm"
                label="Drawn from"
                value={source}
                options={[
                  { value: 'best', label: 'Mixed' },
                  { value: 'lidar', label: 'LiDAR only' },
                  { value: 'general', label: 'General only' },
                ]}
                onChange={setChosen}
              />
            </section>
          )}
          <section className="space-y-1.5">
            <h3 className="font-medium">Metres between lines</h3>
            <SegmentedControl
              size="sm"
              label="Metres between lines"
              value={String(spacing)}
              options={spacings.map((m) => ({ value: String(m), label: String(m) }))}
              onChange={(next) => setEvery(Number(next))}
            />
          </section>
          <section className="space-y-1.5">
            <h3 className="flex items-center gap-1 font-medium">
              File
              <InfoTip label="About the files">
                <span className="block">
                  In ArcGIS Pro use Map, Add Data. A GeoPackage opens as it is; unzip a shapefile first. ELEV_M holds
                  the height of each line.
                </span>
                <span className="mt-1.5 block">
                  The elevation raster is a GeoTIFF in BC Albers, for ArcGIS’s own hillshade, slope or contour tools.
                </span>
              </InfoTip>
            </h3>
            <SegmentedControl size="sm" label="File" value={format} options={FORMATS} onChange={setFormat} />
          </section>
          {job && 'error' in job && <InlineAlert tone="warning">{job.error}</InlineAlert>}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void take('contours')}>
              <Download />
              Contours
            </Button>
            <Button size="sm" variant="outline" onClick={() => void take('heights')}>
              <Download />
              Elevation raster
            </Button>
            {busy && (
              <span className="text-xs text-muted-foreground tabular-nums" role="status">
                {job.total ? `Reading ground, ${job.done} of ${job.total}` : 'Reading ground'}
              </span>
            )}
          </div>
        </fieldset>
      )}
    </PanelDialog>
  )
}
