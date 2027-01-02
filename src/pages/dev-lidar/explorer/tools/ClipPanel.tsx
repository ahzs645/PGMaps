import { Box, Crosshair } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import type { Coordinates } from '../cloud'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { moveSide, plotBox, startBox, THINNEST, type ClipBox } from './clip'

/** Keep the returns inside a box, or everything but those. The six sides can also be dragged in the scene. */
export function ClipPanel({
  c,
  at,
  onClose,
  compact,
}: {
  c: SceneController
  /** The picked return, to put the box round. */
  at: Coordinates | null
  onClose: () => void
  compact?: boolean
}) {
  const { cloud } = c
  const box = c.s.filters.box
  const set = (next: ClipBox | null) => c.filter({ box: next })
  const most = plotBox(cloud)
  const sides = cloud.crs ? ['West', 'East', 'South', 'North'] : ['Lowest X', 'Highest X', 'Lowest Y', 'Highest Y']
  const axes = [
    { label: cloud.crs ? 'West to east' : 'X', names: sides.slice(0, 2) },
    { label: cloud.crs ? 'South to north' : 'Y', names: sides.slice(2) },
    { label: cloud.local && !cloud.local.normalized ? 'Z above minimum' : 'Height', names: ['Bottom', 'Top'] },
  ]
  return (
    <MapToolPanel
      title="Clip box"
      icon={Box}
      aria-label="Clip box"
      help="Hides returns on one side of a box. Counts, voxels, surfaces, sections and exports use only the returns that are left. Raster sheets and tree models stay whole. The box stays when this card is closed and is part of a shared link."
      helpLabel="About the clip box"
      onClose={onClose}
      closeLabel="Close clip box"
      compact={compact}
      hint={box ? 'Drag a handle in the scene, or set the sides here.' : 'No box. All returns are kept.'}
      actions={
        <>
          {at && (
            <Button
              size="xs"
              variant="outline"
              className="mr-auto"
              title="Put the box round the picked return"
              aria-label="Put the box round the picked return"
              onClick={() => set(startBox(cloud, at, box?.keep))}
            >
              <Crosshair /> {!compact && 'Round this return'}
            </Button>
          )}
          {box ? (
            <Button size="xs" variant="outline" onClick={() => set(null)}>
              Remove box
            </Button>
          ) : (
            <Button size="xs" onClick={() => set(startBox(cloud))}>
              Add box
            </Button>
          )}
        </>
      }
    >
      {box && (
        <>
          <SegmentedControl
            label="Returns to keep"
            size="sm"
            value={box.keep}
            options={[
              { value: 'inside', label: 'Keep inside' },
              { value: 'outside', label: 'Keep outside' },
            ]}
            onChange={(keep) => set({ ...box, keep })}
          />
          {axes.map(({ label, names }, axis) => (
            <div key={axis} className="space-y-2">
              <div className="flex justify-between gap-2">
                <span>{label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {num(box.low[axis], 2)} – {num(box.high[axis], 2)} m
                </span>
              </div>
              <Slider
                className="px-1"
                min={most.low[axis]}
                max={most.high[axis]}
                step={0.1}
                minStepsBetweenThumbs={Math.round(THINNEST / 0.1)}
                value={[box.low[axis], box.high[axis]]}
                thumbLabels={names}
                formatValue={(v) => num(v, 2) + ' metres'}
                onValueChange={([low, high]) => {
                  // Only the side that moved. The other can lie between two steps.
                  const side = low !== box.low[axis] ? 'low' : 'high'
                  set(moveSide(cloud, box, axis, side, side === 'low' ? low : high))
                }}
              />
            </div>
          ))}
        </>
      )}
    </MapToolPanel>
  )
}
