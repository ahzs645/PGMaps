import { Columns2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { formatNumber } from '@/lib/format'
import type { ChangeView } from './CityLayers'
import type { View } from './cityModel'
import type { CityData } from './sceneData'
import type { useBuildingArchive } from './history/state/web'

export function CompareDock({
  data,
  read,
  view,
  change,
  close,
}: {
  data: CityData
  read: ReturnType<typeof useBuildingArchive>
  view: View
  change: ChangeView
  close: () => void
}) {
  const position = view.split ?? 50
  const set = (split: number) => change((v) => ({ ...v, split }))
  return (
    <div className="city-compare">
      <div className="city-miniheading">
        <Columns2 size={15} />
        <h2>Building inventories</h2>
        <Button variant="ghost" size="icon-xs" aria-label="Close building comparison" onClick={close}>
          <X size={15} />
        </Button>
      </div>
      {read.loading && <p role="status">Loading Statistics Canada outlines…</p>}
      {read.error && (
        <p role="alert">
          Earlier buildings unavailable.{' '}
          <Button size="xs" variant="secondary" onClick={read.retry}>
            Retry comparison
          </Button>
        </p>
      )}
      {read.data &&
        (!view.shown.buildings ? (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => change((v) => ({ ...v, shown: { ...v.shown, buildings: true } }))}
          >
            Show buildings
          </Button>
        ) : (
          <>
            <div className="city-editions">
              <Button size="xs" variant="ghost" title="Show ODB v3 only" onClick={() => set(100)}>
                Dec 2024 · {formatNumber(read.data.buildings.length)}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => set(50)}>
                Half
              </Button>
              <Button size="xs" variant="ghost" title="Show current outlines only" onClick={() => set(0)}>
                {formatNumber(data.buildings.length)} · {data.asOf.slice(0, 4)}
              </Button>
            </div>
            <Slider
              min={0}
              max={100}
              step={1}
              value={[position]}
              aria-label="Earlier building share"
              formatValue={(v) => v + '% earlier, ' + (100 - v) + '% current'}
              onValueChange={([n]) => set(n)}
            />
            <p>Only buildings change. Differences can reflect mapping methods. Survey dates are unknown.</p>
          </>
        ))}
    </div>
  )
}
