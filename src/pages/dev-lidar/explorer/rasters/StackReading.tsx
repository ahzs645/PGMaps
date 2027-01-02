import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { num } from '../viewState'
import { indexAt, tileNumber } from './overlays'
import { masked, type Sheet } from './stack'
import { TileButtons, tilePlace, TileValue, type TileActions } from './TileDetails'
import type { RasterStack } from './useRasterStack'

export function shortLabel(sheet: Sheet) {
  if (sheet.id.startsWith('local-')) return sheet.label
  if (sheet.id === 'chm-source') return 'CHM'
  if (sheet.id === 'chm') return 'Proxy'
  return sheet.id.toUpperCase()
}

function reading(sheet: Sheet, index: number) {
  const value = sheet.values[index]
  if (index < 0) return 'Outside grid'
  if (!Number.isFinite(value)) return 'NoData'
  const unit = sheet.tile?.unit ? ' ' + sheet.tile.unit : sheet.metres ? ' m' : ''
  return num(value, sheet.tile?.precision ?? 5) + unit + (masked(sheet, value) ? ' (masked)' : '')
}

/** The sheets at one position, in its own units and vertical reference. */
export function StackValues({
  rasters,
  centre,
  hidden = false,
}: {
  rasters: RasterStack
  centre: [number, number]
  /** List the sheets that are switched off too. */
  hidden?: boolean
}) {
  const { frame, sheets, active } = rasters
  if (!frame) return null
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 tabular-nums">
      {sheets
        .filter((sheet) => sheet.visible || hidden)
        .map((sheet) => (
          <div
            key={sheet.id}
            className={
              'contents ' + (sheet === active ? 'font-semibold' : sheet.visible ? '' : 'text-muted-foreground')
            }
          >
            <dt className="max-w-36 truncate" title={sheet.label + ' · ' + sheet.reference}>
              {sheet.tile ? sheet.reference + ' (' + sheet.model + ')' : shortLabel(sheet)}
            </dt>
            <dd className="break-words text-right">{reading(sheet, indexAt(frame, centre, sheet))}</dd>
          </div>
        ))}
    </dl>
  )
}

export function StackReading({
  rasters,
  tileActions,
  onClose,
}: {
  rasters: RasterStack
  tileActions?: TileActions
  onClose: () => void
}) {
  const { frame, centre, active, products, tile, tiles } = rasters
  if (!frame || !centre || !active || !products) return null
  const pair = active.tile && tile !== null ? tiles?.[tile - 1] : undefined
  const width = active.grid?.width ?? frame.width
  const cell = indexAt(frame, centre, active)
  const metre = indexAt(frame, centre)
  const title =
    cell < 0
      ? 'Outside selected grid'
      : active.tile
        ? 'Tile ' + tileNumber(cell, width) + (pair ? ' · ' + tilePlace(pair) : '')
        : 'Cell ' + (Math.floor(cell / width) + 1) + ', ' + ((cell % width) + 1)
  return (
    <section
      aria-label="Raster inspection"
      className="absolute bottom-2.5 left-2.5 right-2.5 z-10 mb-[var(--scene-credits,0px)] max-h-[48%] space-y-2 overflow-auto overscroll-contain rounded-lg border bg-background/95 p-3 text-xs text-foreground shadow-xl sm:bottom-4 sm:left-auto sm:right-4 sm:w-[300px]"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Button variant="ghost" size="icon-xs" aria-label="Clear raster inspection" onClick={onClose}>
          <X />
        </Button>
      </div>
      <p className="tabular-nums text-muted-foreground" role="status">
        {num(centre[0], 2)} E · {num(centre[1], 2)} N
        {metre >= 0 && ' · ' + num(products.counts[metre]) + ' returns in 1 m²'}
      </p>
      {pair && active.tile && tile !== null && (
        <>
          <TileValue pair={pair} metric={active.tile.key} mode={active.tile.mode} />
          {tileActions && <TileButtons tile={tile} actions={tileActions} />}
          <p className="text-[11px] leading-4 text-muted-foreground">
            Measured over the whole tile in the full run. Filters on the returns do not change it.
          </p>
        </>
      )}
      <StackValues rasters={rasters} centre={centre} hidden />
    </section>
  )
}
