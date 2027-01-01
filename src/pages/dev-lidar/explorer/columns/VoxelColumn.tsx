import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { ACTION } from '../DisplayControls'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { bandAt, columnAt, plotColumn, type Column, type HeightBand } from './column'

export function interval(b: HeightBand, size: number) {
  return num(b.level * size, 2) + ' to <' + num((b.level + 1) * size, 2) + ' m'
}
const hits = (n: number) => num(n) + (n === 1 ? ' return' : ' returns')

interface ProfileProps {
  column: { bands: HeightBand[]; peak: number }
  source?: boolean
  size: number
  minimum: number
  picked: number | null
  active: number
  choose: (index: number) => void
}

export function ColumnChart({ column, size, minimum, picked, active, choose, source = false }: ProfileProps) {
  const { bands, peak } = column
  const height = Math.min(122, Math.max(54, (bands[bands.length - 1].level - bands[0].level + 1) * 11))
  const plot = useMemo(() => plotColumn(bands, height), [bands, height])
  const top = 8
  const countY = top + height + 15
  const activeY = top + plot.center(bands[active].level)
  const label = (b: HeightBand) =>
    interval(b, size) +
    ' · ' +
    (source ? num(b.count) + (b.count === 1 ? ' point' : ' points') : hits(b.count)) +
    (b.count < minimum ? ' · below display minimum' : '')
  const ticks = [plot.low, ...(height >= 70 ? [Math.round((plot.low + plot.high) / 2)] : []), plot.high]
  const left = Math.max(32, ...ticks.map((t) => num(t * size, 2).length * 6 + 12))
  const barHeight = Math.max(1, Math.min(14, plot.step - 1))
  const keyIndex: Record<string, number> = {
    Home: 0,
    End: bands.length - 1,
    ArrowDown: active - 1,
    ArrowLeft: active - 1,
    ArrowUp: active + 1,
    ArrowRight: active + 1,
  }
  return (
    <>
      <SizedChart height={countY + 4}>
        {(width) => {
          const w = width - left - 10
          if (w < 20) return null
          const bar = (index: number) => {
            const band = bands[index]
            const selected = index === picked
            const y = top + plot.center(band.level)
            return (
              <rect
                key={index}
                x={left}
                y={y - barHeight / 2}
                width={Math.max(1, (w * band.count) / peak)}
                height={barHeight}
                rx={Math.min(barHeight / 4, 1.5)}
                className={
                  selected
                    ? 'fill-amber-500'
                    : band.count < minimum
                      ? 'fill-slate-400'
                      : 'fill-teal-600 dark:fill-teal-400'
                }
              >
                <title>{label(band)}</title>
              </rect>
            )
          }
          return (
            <svg
              width={width}
              height={countY + 4}
              role="slider"
              tabIndex={0}
              aria-label="Occupied height bands"
              aria-orientation="vertical"
              aria-valuemin={1}
              aria-valuemax={bands.length}
              aria-valuenow={active + 1}
              aria-valuetext={label(bands[active])}
              className="block cursor-pointer touch-pan-y rounded text-muted-foreground focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-teal-600"
              onKeyDown={(e) => {
                const i = keyIndex[e.key]
                if (Number.isInteger(i)) {
                  e.preventDefault()
                  choose(Math.max(0, Math.min(bands.length - 1, i)))
                }
              }}
              onClick={(e) => {
                const index = plot.hit(e.clientY - e.currentTarget.getBoundingClientRect().top - top)
                if (index !== null) choose(index)
              }}
            >
              {ticks.map((t) => {
                const y = top + (plot.high - t) * plot.step
                return (
                  <g key={t}>
                    <line
                      x1={left}
                      y1={y}
                      x2={left + w}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity={0.2}
                      strokeDasharray="3,3"
                    />
                    <text x={left - 10} y={y + 3} fill="currentColor" fontSize={10} textAnchor="end">
                      {num(t * size, 2)}
                    </text>
                  </g>
                )
              })}
              <line x1={left} y1={top} x2={left} y2={top + height} stroke="currentColor" strokeOpacity={0.45} />
              <rect
                x={left}
                y={activeY - Math.max(barHeight, 6) / 2}
                width={w}
                height={Math.max(barHeight, 6)}
                className="fill-teal-600/15"
              />
              {plot.indices.map((i) => (i === picked || i === active ? null : bar(i)))}
              {picked !== null && (
                <path
                  d={'M' + (left - 1) + ',' + (top + plot.center(bands[picked].level)) + ' l-5,-4 v8 z'}
                  className="fill-amber-500"
                />
              )}
              {picked !== null && bar(picked)}
              {active !== picked && (
                <>
                  {bar(active)}
                  <path
                    d={'M' + (left + w + 2) + ',' + activeY + ' l5,-4 v8 z'}
                    className="fill-teal-800 dark:fill-teal-300"
                  />
                </>
              )}
              <g fontSize={10} fill="currentColor">
                <text x={left} y={countY}>
                  0
                </text>
                <text x={left + w / 2} y={countY} textAnchor="middle">
                  {source ? 'Points' : 'Sample returns'}
                </text>
                <text x={left + w} y={countY} textAnchor="end">
                  {num(peak)}
                </text>
              </g>
            </svg>
          )
        }}
      </SizedChart>
      {plot.compressed && (
        <p className="text-[10px] text-muted-foreground">
          Overlapping bars show the highest count. Step through each band below.
        </p>
      )}
    </>
  )
}

function Profile({ c, column, cell }: { c: SceneController; column: Column; cell: number }) {
  const { s, grid } = c
  const { bands } = column
  const voxels = s.mode === 'voxels'
  const minimum = voxels ? s.minimum : 1
  const picked = voxels ? bandAt(bands, Math.floor(grid!.minZ[cell] / s.cell)) : null
  const [focus, setFocus] = useState<{ cell: number; index: number } | null>(null)
  const fallback = picked ?? (s.surface === 'min' ? 0 : bands.length - 1)
  const active = focus?.cell === cell && focus.index < bands.length ? focus.index : fallback
  const band = bands[active]
  const hidden = useMemo(
    () => (minimum > 1 ? bands.reduce((n, b) => n + Number(b.count < minimum), 0) : 0),
    [minimum, bands],
  )
  const choose = (index: number) => {
    const next = bands[index]
    if (voxels && next.count >= minimum) {
      setFocus(null)
      c.chooseCell(next.cell)
    } else {
      setFocus({ cell, index })
    }
  }
  const axis = c.cloud.local && !c.cloud.local.normalized ? 'Z above minimum' : 'Height'
  return (
    <section aria-label="Vertical column profile" className="mt-2 space-y-1.5 border-t pt-2">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <h4 className="font-semibold">Column profile</h4>
        <span className="text-[11px] text-muted-foreground">
          {axis} · {num(s.cell, 2)} m bands
        </span>
      </div>
      <p className="text-[11px] tabular-nums">
        {num(bands.length)} {bands.length === 1 ? 'occupied band' : 'occupied bands'} · {hits(column.total)} · top{' '}
        {num(column.maxZ, 4)} m
      </p>
      <ColumnChart column={column} size={s.cell} minimum={minimum} picked={picked} active={active} choose={choose} />
      <div className="flex items-center gap-2">
        <Button
          size="icon-field"
          variant="outline"
          className="shrink-0"
          aria-label="Lower occupied band"
          disabled={active === 0}
          onClick={() => choose(active - 1)}
        >
          <ChevronDown />
        </Button>
        <output className="min-w-0 flex-1 text-center text-[11px] tabular-nums">
          <span className="block font-medium">{interval(band, s.cell)}</span>
          <span className="text-muted-foreground">
            {hits(band.count)}
            {band.count < minimum ? ' · hidden' : picked === active ? ' · picked voxel' : ''}
          </span>
        </output>
        <Button
          size="icon-field"
          variant="outline"
          className="shrink-0"
          aria-label="Higher occupied band"
          disabled={active === bands.length - 1}
          onClick={() => choose(active + 1)}
        >
          <ChevronUp />
        </Button>
      </div>
      <p className="text-[10px] leading-4 text-muted-foreground">
        Filtered sample only. Gaps leave coverage unknown.
        {column.excludedBelow > 0 && ' ' + hits(column.excludedBelow) + ' below 0 m excluded.'}
        {hidden > 0 &&
          ' ' + num(hidden) + (hidden === 1 ? ' grey band is' : ' grey bands are') + ' below the display minimum.'}
      </p>
      <Button
        size="field"
        variant="outline"
        touchSize="default"
        className={ACTION + ' w-full'}
        onClick={() => {
          c.updateMode('points')
          c.setPicked(c.selection.rows[band.first])
        }}
      >
        Inspect a contributing return
      </Button>
    </section>
  )
}

/** The XY profile remains stable as the user steps between voxels in one column. */
export function VoxelColumn({ c }: { c: SceneController }) {
  const { grid, selectedCell, selection, cloud, s } = c
  const x = grid && selectedCell !== null ? grid.centers[3 * selectedCell] : undefined
  const y = grid && selectedCell !== null ? grid.centers[3 * selectedCell + 1] : undefined
  const column = useMemo(
    () =>
      grid && x !== undefined && y !== undefined ? columnAt(grid, cloud.positions, selection.rows, x, y, s.cell) : null,
    [cloud.positions, grid, selection.rows, s.cell, x, y],
  )
  if (!column?.total || selectedCell === null) return null
  return <Profile key={[s.mode, x, y, s.cell, s.minimum].join('/')} c={c} column={column} cell={selectedCell} />
}
