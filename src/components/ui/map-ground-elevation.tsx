/**
 * What the ground under a map is drawn from: a line and the contour spacing under the layers in the
 * Basemap button, and a window with the rest, LiDAR of one's own included.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Download, FileUp, SlidersHorizontal, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FileButton } from '@/components/ui/file-button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { useMap } from '@/components/ui/map'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { LIDAR_ZOOM, spacingsFor, type Spacing } from '@/lib/groundElevation/groundTile'
import { ground, lookAt } from '@/lib/groundElevation/groundTiles'
import type { View } from '@/lib/groundElevation/groundMessages'
import { lidarBcHere, MOST_FILES, type LidarBcFile } from '@/lib/groundElevation/lidarBcHere'

type Bounds = [number, number, number, number]
export interface GroundView extends View {
  zoom: number
  bounds: Bounds
}
export const useGround = () => useSyncExternalStore(ground.subscribe, ground.get)

/** Reports what covers the map's view, each time it comes to rest. Goes inside the map. */
export function GroundWatch({ onView }: { onView: (view: GroundView) => void }) {
  const { map, isLoaded } = useMap()
  const { files } = useGround()
  // A file added changes what covers the view.
  const added = files.filter((f) => f.bounds).length
  useEffect(() => {
    if (!map || !isLoaded) return
    let latest = 0
    const look = () => {
      const turn = ++latest
      const box = map.getBounds()
      const bounds: Bounds = [box.getWest(), box.getSouth(), box.getEast(), box.getNorth()]
      const zoom = map.getZoom()
      void lookAt(bounds).then((view) => {
        if (turn === latest) onView({ ...view, zoom, bounds })
      })
    }
    look()
    map.on('moveend', look)
    return () => {
      latest = -1
      map.off('moveend', look)
    }
  }, [map, isLoaded, added, onView])
  return null
}

export const lidarShare = (view: View) => Math.max(view.nrcan, view.own)

/** One line on what the ground in view is drawn from. */
export function groundText(view: GroundView | null, source: 'best' | 'general') {
  const general = 'General, about 20 m'
  if (!view) return 'Looking for 1 m LiDAR…'
  const share = lidarShare(view)
  if (source === 'general') return `${general}.`
  if (!share) return view.unread ? `${general}. LiDAR did not answer.` : `${general}.`
  if (view.zoom < LIDAR_ZOOM) return `${general}. Zoom in for LiDAR.`
  return share > 0.97 ? '1 m LiDAR.' : 'Part 1 m LiDAR, part general.'
}

/** Under the layers: what is in view, how close the contours are, and the way to the rest. */
export function GroundElevationChoice({
  view,
  contours,
  onOpen,
  onExport,
}: {
  view: GroundView | null
  contours: boolean
  onOpen: () => void
  onExport: () => void
}) {
  const { source, spacing } = useGround()
  const fine = !!view && lidarShare(view) > 0 && source === 'best' && view.zoom >= LIDAR_ZOOM
  const spacings = spacingsFor(fine)
  return (
    <div className="w-56 space-y-1.5 border-t pt-2" data-ground-elevation>
      <p className="flex items-center gap-1 text-2xs leading-4 text-muted-foreground">
        <span className="min-w-0 flex-1" data-ground-text>
          {groundText(view, source)}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Export contours"
          title="Export contours"
          disabled={!view}
          onClick={onExport}
        >
          <Download />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Elevation settings"
          title="Elevation settings"
          onClick={onOpen}
        >
          <SlidersHorizontal />
        </Button>
      </p>
      {contours && (
        <SegmentedControl
          size="sm"
          label="Metres between lines"
          // A closer spacing chosen on LiDAR is drawn here as the closest this ground can hold.
          value={String(spacings.includes(spacing) ? spacing : spacings[1])}
          options={spacings.map((m) => ({ value: String(m), label: m ? `${m}${fine ? '' : ' m'}` : 'Auto' }))}
          onChange={(next) => ground.set({ spacing: Number(next) as Spacing })}
        />
      )}
    </div>
  )
}

/** Which ground the map uses, where the LiDAR is, and LiDAR of one's own. */
export function GroundElevationDialog({
  view,
  lidarShown,
  onLidarShown,
  onClose,
}: {
  view: GroundView | null
  lidarShown: boolean
  onLidarShown: (shown: boolean) => void
  onClose: () => void
}) {
  const { files, source } = useGround()
  const box = view?.bounds.join(',')
  const [here, setHere] = useState<LidarBcFile[] | 'failed' | null>(null)
  useEffect(() => {
    if (!box) return
    const stop = new AbortController()
    lidarBcHere(box.split(',').map(Number) as Bounds, fetch, stop.signal).then(setHere, () => {
      if (!stop.signal.aborted) setHere('failed')
    })
    return () => stop.abort()
  }, [box])
  return (
    <PanelDialog size="md" title="Elevation" subtitle={groundText(view, source)} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <section className="space-y-2">
          <h3 className="flex items-center gap-1 font-medium">
            Ground used
            <InfoTip label="About the elevation">
              <span className="block">
                With LiDAR, each place uses the finest ground there is: a file you add, then NRCan’s 1 m LiDAR, then
                general elevation. Where they meet, only the general ground is eased, never the LiDAR.
              </span>
              <span className="mt-1.5 block">
                Near Prince George the general elevation is out by about 5 m, up to 12 m in places, so its contours are
                20 m apart, or 10 m if you choose. LiDAR can hold 1 m.
              </span>
            </InfoTip>
          </h3>
          <SegmentedControl
            size="sm"
            label="Ground used"
            value={source}
            options={[
              { value: 'best', label: 'With LiDAR' },
              { value: 'general', label: 'General only' },
            ]}
            onChange={(next) => ground.set({ source: next })}
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={lidarShown}
              onChange={(event) => onLidarShown(event.target.checked)}
            />
            <span className="size-2 rounded-sm bg-blue-600" aria-hidden />
            Tint where LiDAR is on the map
          </label>
        </section>
        <section className="space-y-2">
          <h3 className="flex items-center gap-1 font-medium">
            LidarBC files under this view
            <InfoTip label="About LidarBC">
              The Province’s own 1 m ground. Its server does not let PGMaps read the files, so you download one and add
              it below. A sheet can be empty in places.
            </InfoTip>
          </h3>
          {here === null ? (
            <InlineAlert loading>Looking for files under this view</InlineAlert>
          ) : here === 'failed' ? (
            <InlineAlert tone="warning">LidarBC did not answer. Close this and try again.</InlineAlert>
          ) : !here.length ? (
            <p className="text-muted-foreground">LidarBC lists no 1 m ground under this view.</p>
          ) : here.length > MOST_FILES ? (
            <p className="text-muted-foreground">{here.length} files cover this view. Zoom in to choose from fewer.</p>
          ) : (
            <ul className="divide-y rounded-md border" data-lidarbc-files>
              {here.map((file) => (
                <li key={file.url} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">
                    {file.sheet} <span className="text-muted-foreground">{file.year}</span>
                  </span>
                  {file.mb && <span className="text-xs text-muted-foreground tabular-nums">about {file.mb} MB</span>}
                  <Button asChild size="icon-xs" variant="ghost">
                    <a href={file.url} target="_blank" rel="noreferrer" aria-label={`Download ${file.name}`}>
                      <Download />
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="space-y-2">
          <h3 className="flex items-center gap-1 font-medium">
            Your LiDAR files
            <InfoTip label="About added files">
              Any bare-earth GeoTIFF in UTM or BC Albers works. It stays in this browser and is not uploaded.
            </InfoTip>
          </h3>
          <FileButton
            label="LiDAR ground files"
            accept=".tif,.tiff"
            multiple
            onFiles={(picked) => {
              for (const file of picked) void ground.add(file)
            }}
          >
            <FileUp />
            Choose files
          </FileButton>
          {files.length > 0 && (
            <ul className="divide-y rounded-md border" data-ground-files>
              {files.map(({ key, name, cellM, error }) => (
                <li key={key} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{name}</span>
                    {error && <span className="block text-xs text-destructive">{error}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {cellM ? `${Number(cellM.toFixed(2))} m` : error ? '' : 'Reading'}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Remove ${name}`}
                    onClick={() => void ground.remove(key)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PanelDialog>
  )
}
