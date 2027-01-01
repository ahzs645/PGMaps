/** A round of ground lifted out of the map to turn over, stand in and save, with the relief view on it. */
import { useEffect, useMemo, useState } from 'react'
import { reliefRgba, reliefValues, type ReliefQuality } from '@pgmaps/geo-toolkit/terrain/relief'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { DialogShell } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { GroundBlockView } from '@/features/relief-lens/block/GroundBlockView'
import { readGround } from '@/features/relief-lens/ground'
import { lookInUse, type ReliefLensState } from '@/features/relief-lens/reliefLensState'

const RADII = [
  { value: '150', label: '300 m' },
  { value: '400', label: '800 m' },
  { value: '1000', label: '2 km' },
] as const
/** Cells a side of the block's picture. */
const PICTURE_CELLS = { full: 900, light: 512 }

type Ground = { key: string; window: GroundWindow | null; failed: boolean }

export default function BlockDialog({
  center,
  state,
  quality,
  onClose,
}: {
  center: { lng: number; lat: number }
  state: ReliefLensState
  quality: ReliefQuality
  onClose: () => void
}) {
  // The block is of the place it was opened on, however the map moves under the dialog.
  const [{ lng, lat }] = useState(center)
  const [radius, setRadius] = useState<string>('400')
  const [ground, setGround] = useState<Ground | null>(null)
  const maxCells = PICTURE_CELLS[quality]
  useEffect(() => {
    const abort = new AbortController()
    readGround([lng, lat], Number(radius), { signal: abort.signal, maxCells }).then(
      (window) => setGround({ key: radius, window, failed: false }),
      () => {
        if (!abort.signal.aborted) setGround({ key: radius, window: null, failed: true })
      },
    )
    return () => abort.abort()
  }, [lng, lat, radius, maxCells])
  const here = ground?.key === radius ? ground : null
  const { settings } = state
  const drape = useMemo(() => {
    if (!here?.window) return null
    const { window } = here
    const look = lookInUse(state)
    const rgba = reliefRgba(
      reliefValues(window, settings, { quality: 'light' }),
      { ...look, anaglyph: null },
      window.elevations,
    )
    return new ImageData(new Uint8ClampedArray(rgba), window.width, window.height)
    // The dialog covers the controls, so the state it opened with is the one it keeps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here])
  return (
    <DialogShell
      title="3D block of ground"
      size="xl"
      onClose={onClose}
      contentProps={{ 'data-testid': 'block-dialog' }}
    >
      <div className="flex h-[70dvh] flex-col gap-3">
        <SegmentedControl label="Width of the block" options={[...RADII]} value={radius} onChange={setRadius} />
        {here?.failed && (
          <InlineAlert tone="warning">The ground could not be read. Close this and try again.</InlineAlert>
        )}
        {here && !here.failed && !here.window && (
          <InlineAlert tone="info">There is no ground to read here.</InlineAlert>
        )}
        {!here && <p className="text-sm text-muted-foreground">Reading the ground…</p>}
        {here?.window && (
          <div className="min-h-0 flex-1">
            <GroundBlockView
              window={here.window}
              drape={drape}
              sun={{ azimuth: settings.sunAzimuth, altitude: settings.sunAltitude }}
              exaggeration={2}
              name={`Ground at ${lat.toFixed(4)}, ${lng.toFixed(4)}`}
              attribution="Ground: Mapterhorn (mapterhorn.com/attribution)"
              className="h-full"
            />
          </div>
        )}
      </div>
    </DialogShell>
  )
}
