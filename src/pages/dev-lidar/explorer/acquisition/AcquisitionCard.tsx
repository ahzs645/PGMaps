import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { KeyValueRows, type KeyValueRow } from '@/components/ui/map-panels'
import { PickedCard } from '../structure/LayerFile'
import { num } from '../viewState'
import { cellCenter, type OcclusionGrid, type VisibilityCell } from './acquisition'
import { CLASS_LEGEND, type ScannerItems } from './scene'

type Shown =
  | { kind: 'scanner'; items: ScannerItems; item: number }
  | { kind: 'occlusion'; grid: OcclusionGrid; cells: readonly VisibilityCell[]; item: number }

function describe(shown: Shown): {
  title: ReactNode
  position: number[]
  rows: (KeyValueRow | undefined)[]
  note?: string
} {
  const { item } = shown
  if (shown.kind === 'occlusion') {
    const cell = shown.cells[item]
    return {
      title: (
        <span className="flex items-center gap-1.5">
          <span className="size-3 shrink-0 rounded-sm" style={{ background: CLASS_LEGEND[cell.state].colour }} />
          {CLASS_LEGEND[cell.state].label} voxel
        </span>
      ),
      position: cellCenter(shown.grid, cell.index),
      rows: [
        { label: 'Cell index', value: cell.index.join(' · ') },
        { label: 'Hit pulses', value: num(cell.hits) },
        { label: 'Passed through', value: num(cell.misses) },
        { label: 'Behind a return', value: num(cell.blocked) },
        { label: 'Blocked fraction', value: cell.fraction === null ? 'Unavailable' : num(cell.fraction, 4) },
      ],
    }
  }
  const { samples, stations, trackAt } = shown.items
  const sample = samples[item]
  const track = trackAt(item)
  const station = sample ? undefined : stations[item - samples.length]
  const time = sample?.[3] ?? station?.time
  return {
    title: station?.id ?? track!.path.id,
    position: sample ?? station!.xyz,
    note: station?.note,
    rows: [
      track && {
        label: 'Path position',
        value: num(item - track.offset + 1) + ' of ' + num(track.path.samples.length),
      },
      { label: 'Quality', value: station?.quality ?? track?.path.quality },
      { label: 'Time', value: time === undefined ? 'Unavailable' : num(time, 3) + ' s' },
    ],
  }
}

/** The card of a picked sample, station or voxel. Its buttons step through everything the layer shows. */
export function AcquisitionCard({
  shown,
  synthetic,
  pick,
}: {
  shown: Shown
  synthetic: boolean
  pick: (item: number | null) => void
}) {
  const { item } = shown
  const count = shown.kind === 'scanner' ? shown.items.count : shown.cells.length
  const { title, position, rows, note } = describe(shown)
  return (
    <PickedCard
      label={shown.kind === 'scanner' ? 'Scanner inspection' : 'Occlusion inspection'}
      title={title}
      synthetic={synthetic}
      closeLabel={shown.kind === 'scanner' ? 'Close scanner inspection' : 'Close occlusion inspection'}
      onClose={() => pick(null)}
    >
      <KeyValueRows
        rows={[
          ...rows,
          {
            label: shown.kind === 'scanner' ? 'XYZ in file (m)' : 'Centre in file (m)',
            value: position
              .slice(0, 3)
              .map((n) => num(n, 4))
              .join(' · '),
          },
        ]}
      />
      {note && <p className="break-words text-[11px] text-muted-foreground">{note}</p>}
      <div className="flex items-center justify-between gap-2 border-t pt-2">
        <Button
          size="icon-field"
          variant="outline"
          aria-label="Previous visible item"
          disabled={item === 0}
          onClick={() => pick(item - 1)}
        >
          <ChevronLeft />
        </Button>
        <NumberField
          label="Visible item"
          hideLabel
          className="w-[82px]"
          value={item + 1}
          min={1}
          max={count}
          step={1}
          precision={0}
          updateOn="commit"
          inputClassName="h-8 text-center md:text-xs"
          onValueChange={(v) => pick(Math.round(v) - 1)}
        />
        <span className="text-muted-foreground">of {num(count)}</span>
        <Button
          size="icon-field"
          variant="outline"
          aria-label="Next visible item"
          disabled={item === count - 1}
          onClick={() => pick(item + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </PickedCard>
  )
}
