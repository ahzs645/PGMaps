import { ArrowUpRight, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { cn } from '@/lib/utils'
import type { Cloud } from '../cloud'
import { ACTION } from '../DisplayControls'
import { formatTileValue, TILE_METRICS, tileValue, type TileMetric, type TilePair } from '../tileMetrics'
import { tileCell, type TileMode } from './overlays'
import { masked, type Sheet } from './stack'
import { downloadPairs } from './tileExport'
import type { RasterStack } from './useRasterStack'

const MODELS = { fm: 'ForestMamba', sat: 'SegmentAnyTree', delta: 'FM − SAT' } as const
const GROUPS = [...new Set(TILE_METRICS.map((m) => m.group))]
const NOTE = 'text-[11px] leading-4 text-muted-foreground'

/** What the scene around the tile layer can do with one tile. */
export interface TileActions {
  /** Keep only the returns of this tile. */
  showReturns: (tile: number) => void
  /** Open the tile's denser sample. Absent until the survey file is attached. */
  detail?: (tile: number) => void
  /** Choose the survey file with the denser samples. Only Nazko has one. */
  attach?: () => void
}

export const tilePlace = (pair: TilePair) => (pair.fm.edge_tile ? 'Plot edge' : 'Interior')

/** One metric of one tile: the value on the sheet, then what each model gives. */
export function TileValue({ pair, metric, mode }: { pair: TilePair; metric: TileMetric; mode: TileMode }) {
  const info = TILE_METRICS.find((m) => m.key === metric)!
  const show = (v: TileMode) => formatTileValue(metric, tileValue(pair, metric, v), v)
  return (
    <div>
      <p className="flex items-center gap-1 font-medium">
        {info.label}
        <InfoTip label={'About ' + info.label}>{info.description}</InfoTip>
      </p>
      <p className="text-xl font-semibold tabular-nums">{show(mode)}</p>
      {info.modelDependent ? (
        <dl className="mt-1 space-y-0.5">
          {(['fm', 'sat', 'delta'] as const).map((v) => (
            <div key={v} className={cn('flex justify-between gap-2', v === mode && 'font-medium')}>
              <dt>{MODELS[v]}</dt>
              <dd className="tabular-nums">{show(v)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className={NOTE}>Shared by both models</p>
      )}
    </div>
  )
}

export function TileButtons({ tile, actions }: { tile: number; actions: TileActions }) {
  const { showReturns, detail, attach } = actions
  return (
    <div className="grid gap-1.5">
      <Button size="field" variant="outline" touchSize="default" className={ACTION} onClick={() => showReturns(tile)}>
        Show only its returns
      </Button>
      {(detail || attach) && (
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          onClick={() => (detail ? detail(tile) : attach?.())}
        >
          {detail ? 'Open detailed sample' : 'Attach survey for more detail…'} <ArrowUpRight />
        </Button>
      )}
    </div>
  )
}

/** The tiles of the plot by the sheet's own metric, with everything known about the selected one. */
export function TileDetails({
  cloud,
  sheet,
  rasters,
  actions,
  onMetric,
}: {
  cloud: Cloud
  sheet: Sheet
  /** Holds the selected tile, which is the position picked in the scene. */
  rasters: Pick<RasterStack, 'tile' | 'selectTile'>
  actions?: TileActions
  onMetric: (metric: TileMetric) => void
}) {
  const { tiles } = cloud
  if (!tiles || !sheet.tile) return null
  const { tile, selectTile } = rasters
  const { key, mode } = sheet.tile
  const pair = tile === null ? null : tiles[tile - 1]
  const ranked = tiles
    .map((t, i) => ({ tile: i + 1, pair: t, value: tileValue(t, key, mode) }))
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.tile - b.tile)
  const shown = ranked.filter(({ value }) => value !== null).length
  const total = (model: 'fm' | 'sat') => tiles.reduce((n, t) => n + (t[model].n_trees ?? 0), 0)
  return (
    <div className="space-y-3 border-t pt-3">
      <section aria-label="Selected tile" className="space-y-2">
        {pair && tile !== null ? (
          <>
            <h4 className="font-semibold">
              Tile {tile} · {tilePlace(pair)}
            </h4>
            <TileValue pair={pair} metric={key} mode={mode} />
            {actions && <TileButtons tile={tile} actions={actions} />}
            <p className={NOTE}>Trees are counted by their apex. Returns can include parts of neighbouring crowns.</p>
          </>
        ) : (
          <p className={NOTE}>Select a tile in the scene or in the list.</p>
        )}
      </section>
      <section aria-label="Tiles by value">
        <h4 className="mb-1 font-medium">
          Highest first · {shown === tiles.length ? tiles.length + ' tiles' : shown + ' of ' + tiles.length + ' tiles'}
        </h4>
        <ol className="max-h-44 overflow-y-auto overscroll-contain rounded-md border">
          {ranked.map((row, i) => {
            const out = row.value === null || masked(sheet, sheet.values[tileCell(row.tile, sheet.grid!.width)])
            return (
              <li key={row.tile}>
                <button
                  type="button"
                  aria-pressed={row.tile === tile}
                  className={cn(
                    'grid w-full grid-cols-[1.5rem_1fr_auto] gap-2 px-2 py-1 text-left tabular-nums hover:bg-muted aria-pressed:bg-accent aria-pressed:font-semibold touch:py-2.5',
                    out && 'text-muted-foreground',
                  )}
                  onClick={() => selectTile(row.tile === tile ? null : row.tile)}
                >
                  <span className="text-muted-foreground">{row.value === null ? '' : i + 1}</span>
                  <span>Tile {row.tile}</span>
                  <span>
                    {formatTileValue(key, row.value, mode)}
                    {row.value !== null && out && ' · masked'}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </section>
      {pair && (
        <details>
          <summary className="cursor-pointer font-medium">All metrics of tile {tile}</summary>
          {GROUPS.map((group) => (
            <section key={group} className="mt-2">
              <h5 className="text-2xs text-muted-foreground">{group}</h5>
              {TILE_METRICS.filter((m) => m.group === group).map((m) => {
                const compare = m.modelDependent ? mode : 'fm'
                return (
                  <div key={m.key} className="flex items-center">
                    <button
                      type="button"
                      title={'Colour the tiles by ' + m.label}
                      aria-pressed={m.key === key}
                      className="flex min-w-0 flex-1 justify-between gap-2 rounded-md px-1 py-1 text-left hover:bg-muted aria-pressed:font-semibold touch:py-2.5"
                      onClick={() => m.key !== key && onMetric(m.key)}
                    >
                      <span>{m.label}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatTileValue(m.key, tileValue(pair, m.key, compare), compare)}
                      </span>
                    </button>
                    <InfoTip label={'About ' + m.label}>{m.description}</InfoTip>
                  </div>
                )
              })}
            </section>
          ))}
        </details>
      )}
      <p className={NOTE}>
        From the full processing run, so filters on the returns do not change these values. Over all tiles ForestMamba
        accepted {total('fm')} trees and SegmentAnyTree {total('sat')}. Both are model estimates, and their difference
        does not show which is right.
      </p>
      <Button
        size="field"
        variant="outline"
        touchSize="default"
        className={ACTION + ' w-full'}
        onClick={() => downloadPairs(tiles, cloud)}
      >
        <Download /> Both models · CSV
      </Button>
    </div>
  )
}
