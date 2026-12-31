/**
 * "Save for GIS" for any raster source on a map card: an area (the host's blocks, polygons and road
 * corridors, the map's view, or an area drawn on the map), then a ZIP of GeoTIFFs on the source's own
 * grid, clipped, with an ArcGIS `.clr`, a QGIS `.qml` and a README (`saveRasterForGis`). The host
 * supplies the areas and the drawing; this section only chooses and saves.
 */
import { useState } from 'react'
import { Pentagon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { RasterFormatField, useRasterFormatChoice } from '@/components/ui/raster-format-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { rasterFileStem, rasterKindOf } from '@/lib/rasterSources/save'
import type { RasterSource, RasterStyle } from '@/lib/rasterSources/types'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import { saveRasterForGis, type RasterSaveArea } from './saveRasterForGis'

/** A card's view of the map's area sketch. */
export interface RasterAreaDrawing {
  active: boolean
  canStart: boolean
  points: number
  start: () => void
  cancel: () => void
}

export interface RasterAreaGroup {
  label: string
  areas: RasterSaveArea[]
}

const VIEW_ID = 'view'
const DRAWN_ID = 'drawn'
const ALL_ID = 'all-first-group'

type SaveState =
  | { status: 'idle' }
  | { status: 'saving'; done: number; total: number }
  | { status: 'done'; text: string }
  | { status: 'failed'; message: string }

const cellText = ([x, y]: readonly [number, number]) =>
  Math.abs(x - y) < 0.05 * Math.max(x, y) ? `${x.toFixed(1)} m` : `${x.toFixed(1)} x ${y.toFixed(1)} m`

export function RasterSaveSection({
  source,
  style,
  classesNote,
  groups,
  viewBounds,
  drawing,
  drawnArea,
  year,
  files,
  about,
}: {
  source: RasterSource
  style: RasterStyle
  /** The README's line on the colours. */
  classesNote: string
  groups: readonly RasterAreaGroup[]
  viewBounds: () => LonLatBounds | null
  drawing: RasterAreaDrawing
  drawnArea: { id: string; name: string; geometry: GeoJSON.Polygon; areaHa: number } | null
  year?: number
  files?: readonly (Blob & { name: string })[]
  /** Extra words for the InfoTip, after the general ones. */
  about?: string
}) {
  const first = groups[0]
  const [picked, setPicked] = useState('')
  const [save, setSave] = useState<SaveState>({ status: 'idle' })
  const kind = rasterKindOf(source)
  const [formatId, setFormatId] = useRasterFormatChoice(`raster-save-${kind}`, kind)
  const [lastDrawn, setLastDrawn] = useState(drawnArea)
  if (drawnArea !== lastDrawn) {
    setLastDrawn(drawnArea)
    if (drawnArea) setPicked(DRAWN_ID)
  }
  const choice = picked || (drawnArea ? DRAWN_ID : (first?.areas[0]?.id ?? VIEW_ID))
  const areasFor = (id: string): { areas: RasterSaveArea[]; name: string } | null => {
    if (id === VIEW_ID) {
      const b = viewBounds()
      if (!b) return null
      const [w, s, e, n] = b
      const ring = [
        [w, s],
        [e, s],
        [e, n],
        [w, n],
        [w, s],
      ]
      return {
        areas: [{ id: VIEW_ID, name: 'Plan view', shape: { type: 'Polygon', coordinates: [ring] } }],
        name: 'plan-view',
      }
    }
    if (id === DRAWN_ID)
      return drawnArea
        ? { areas: [{ id: drawnArea.id, name: drawnArea.name, shape: drawnArea.geometry }], name: 'drawn-area' }
        : null
    if (id === ALL_ID) return first ? { areas: first.areas, name: first.label } : null
    const area = groups.flatMap((g) => g.areas).find((a) => a.id === id)
    return area ? { areas: [area], name: area.name } : null
  }
  const run = () => {
    const chosen = areasFor(choice)
    if (!chosen) return setSave({ status: 'failed', message: 'Choose an area to save.' })
    setSave({ status: 'saving', done: 0, total: chosen.areas.length })
    // No await before this: the save dialog opens inside the click.
    saveRasterForGis({
      source,
      style,
      classesNote,
      areas: chosen.areas,
      year,
      files,
      zipName: rasterFileStem(source, `${chosen.name}${year ? `-${year}` : ''}`),
      format: formatId,
      onProgress: (done, total) => setSave({ status: 'saving', done, total }),
    }).then(
      ({ save: result, notes }) => {
        if (result.outcome === 'cancelled') return setSave({ status: 'idle' })
        const cell = notes[0] ? `, ${cellText(notes[0].cellSizeM)} cells` : ''
        setSave({
          status: 'done',
          text: `${result.outcome === 'saved' ? 'Saved' : 'Downloaded'} ${result.fileName}: ${notes.length} GeoTIFF${notes.length === 1 ? '' : 's'}${cell}.`,
        })
      },
      (error) =>
        setSave(
          (error as { name?: string })?.name === 'AbortError'
            ? { status: 'idle' }
            : { status: 'failed', message: error instanceof Error ? error.message : 'The data could not be saved.' },
        ),
    )
  }
  return (
    <div className="border-t pt-2" data-testid="raster-save">
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate font-medium">Save for GIS</span>
        <InfoTip label="About saving for GIS" bubbleClassName="max-w-72">
          The source&apos;s own cells inside the area, as GeoTIFFs for ArcGIS Pro or QGIS on the source&apos;s own grid
          and CRS, never resampled or corrected, with no data outside the area. Each has a colour map (.clr) for ArcGIS
          and a style (.qml) for QGIS in the plan&apos;s colours, and a README with the source&apos;s credit and
          licence. An area too large for full resolution is read from an overview, and the README says so. {about}
        </InfoTip>
      </div>
      <StyledSelect
        className="mt-1 w-full"
        value={choice}
        onValueChange={(value) => {
          setPicked(value)
          setSave({ status: 'idle' })
        }}
        aria-label="Area to save"
      >
        {drawnArea && (
          <option value={DRAWN_ID}>
            {drawnArea.name} · {drawnArea.areaHa.toFixed(2)} ha
          </option>
        )}
        <option value={VIEW_ID}>The plan&apos;s view</option>
        {first && first.areas.length > 1 && (
          <option value={ALL_ID}>
            Every one of {first.label.toLowerCase()} ({first.areas.length} files)
          </option>
        )}
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </optgroup>
        ))}
      </StyledSelect>
      <RasterFormatField className="mt-1" kind={kind} value={formatId} onChange={setFormatId} />
      {drawing.active ? (
        <InlineAlert className="mt-1">
          <span>
            {drawing.points < 3 ? 'Click points on the plan.' : 'Click the first point or double-click to close.'}
          </span>
          <Button size="2xs" variant="outline" className="mt-1 w-full" onClick={drawing.cancel}>
            Cancel
          </Button>
        </InlineAlert>
      ) : (
        <div className="mt-1 flex gap-1">
          <Button size="2xs" variant="outline" className="flex-1" disabled={!drawing.canStart} onClick={drawing.start}>
            <Pentagon className="size-3" aria-hidden="true" />
            Draw area
          </Button>
          <Button size="2xs" variant="outline" className="flex-1" disabled={save.status === 'saving'} onClick={run}>
            {save.status === 'saving' ? 'Saving…' : 'Save GeoTIFF…'}
          </Button>
        </div>
      )}
      <div role="status" className="mt-1 text-2xs text-muted-foreground empty:hidden">
        {save.status === 'saving' &&
          save.total > 1 &&
          `Reading ${Math.min(save.done + 1, save.total)} of ${save.total}…`}
        {save.status === 'done' && save.text}
      </div>
      {save.status === 'failed' && <InlineAlert tone="error">{save.message}</InlineAlert>}
    </div>
  )
}
