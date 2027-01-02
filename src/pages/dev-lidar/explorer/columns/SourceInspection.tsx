import { ChevronDown, ChevronUp, Rows3, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ACTION } from '../DisplayControls'
import { num } from '../viewState'
import type { SourceVoxelsData } from './sourceGrid'
import { sourceCell, sourceColumn } from './sourceScene'
import { ColumnChart, interval } from './VoxelColumn'

interface Props {
  data: SourceVoxelsData
  indices: Uint32Array
  display: number
  pick: (display: number | null) => void
  sliced: boolean
  slice: (start: number | null) => void
}

export function SourceInspection({ data, indices, display, pick, sliced, slice }: Props) {
  const selected = sourceCell(data, indices[display])
  const size = data.summary.voxel_size_m[0]
  const column = sourceColumn(data, indices, display)
  const { bands, active } = column
  const choose = (i: number) => pick(bands[i].display)
  return (
    <section
      aria-label="Source voxel inspection"
      className="absolute bottom-2.5 left-2.5 right-2.5 z-10 mb-[var(--scene-credits,0px)] max-h-[56%] space-y-2.5 overflow-auto overscroll-contain rounded-lg border bg-background/95 p-3 text-xs text-foreground shadow-xl sm:bottom-4 sm:left-auto sm:right-4 sm:max-h-[68%] sm:w-[280px]"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Source voxel</h3>
        <Button size="icon-xs" variant="ghost" aria-label="Dismiss source voxel" onClick={() => pick(null)}>
          <X />
        </Button>
      </div>
      <div className="space-y-1 text-[11px] tabular-nums">
        <p>
          East {num(selected.east, 3)} m · North {num(selected.north, 3)} m
        </p>
        <p className="text-muted-foreground">
          Column {selected.x + 1} · Row {selected.y + 1} · Band {selected.level + 1}
        </p>
      </div>
      <div className="space-y-1.5">
        <h4 className="text-[11px] font-medium">
          Visible column · {num(bands.length)} {bands.length === 1 ? 'band' : 'bands'} · {num(column.total)}{' '}
          {column.total === 1 ? 'point' : 'points'}
        </h4>
        <div className="flex items-center gap-2">
          <Button
            size="icon-field"
            variant="outline"
            className="shrink-0"
            aria-label="Lower visible band"
            disabled={active === 0}
            onClick={() => choose(active - 1)}
          >
            <ChevronDown />
          </Button>
          <output className="min-w-0 flex-1 text-center tabular-nums">
            <span className="block font-semibold">
              {num(selected.count)} {selected.count === 1 ? 'point' : 'points'}
            </span>
            <span className="text-[11px] text-muted-foreground">{interval(bands[active], size)} above DTM</span>
          </output>
          <Button
            size="icon-field"
            variant="outline"
            className="shrink-0"
            aria-label="Higher visible band"
            disabled={active === bands.length - 1}
            onClick={() => choose(active + 1)}
          >
            <ChevronUp />
          </Button>
        </div>
        <ColumnChart source column={column} size={size} minimum={1} picked={active} active={active} choose={choose} />
      </div>
      <Button
        touchSize="default"
        className={ACTION + ' w-full'}
        variant="outline"
        size="field"
        onClick={() => slice(sliced ? null : selected.bottom)}
      >
        <Rows3 /> {sliced ? 'Show all heights' : 'Slice at this height'}
      </Button>
      <p className="text-[11px] leading-4 text-muted-foreground">
        Counted in the full survey. Filters on the returns do not change it. Bands without a bar are unknown, not zero.
      </p>
    </section>
  )
}
