import { Trees } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { num } from '../viewState'
import { MIN_HEIGHT, RADIUS, SPACING } from './found'
import type { FindTrees } from './useFindTrees'

/** Split the returns round a click, or of the whole plot, into separate trees. */
export function FindTreesPanel({
  trees,
  onClose,
  compact,
}: {
  trees: FindTrees
  onClose: () => void
  compact?: boolean
}) {
  const { search, split, status, error, placed } = trees
  const { spot } = search
  const list = split?.trees
  const fields = [
    ...(spot
      ? [
          {
            label: 'Radius',
            value: spot.radius,
            text: num(spot.radius) + ' m',
            min: RADIUS.least,
            max: RADIUS.most,
            step: 1,
            set: (radius: number, again: boolean) => trees.change({ spot: { ...spot, radius } }, again),
          },
        ]
      : []),
    {
      label: 'Crown width',
      value: search.spacing,
      text: num(search.spacing, 2) + '×',
      min: SPACING.least,
      max: SPACING.most,
      step: 0.05,
      set: (spacing: number, again: boolean) => trees.change({ spacing }, again),
    },
    {
      label: 'Lowest tree',
      value: search.minHeight,
      text: num(search.minHeight) + ' m',
      min: MIN_HEIGHT.least,
      max: MIN_HEIGHT.most,
      step: 1,
      set: (minHeight: number, again: boolean) => trees.change({ minHeight }, again),
    },
  ]
  return (
    <MapToolPanel
      title="Find trees"
      icon={Trees}
      aria-label="Find trees"
      help="Splits the returns into separate trees in this browser, from their positions alone. It is an estimate and rougher than a trained model: crowns that touch can come out as one tree, and a wide crown as several. Raise the crown width for broad trees and lower it for narrow ones. Buildings and poles are split like trees. Returns under 1 m above the ground stay out. The trees are one more model under Segments, and work with its colours, filters and exports."
      helpLabel="About finding trees"
      onClose={onClose}
      closeLabel="Close find trees"
      compact={compact}
      hint={spot ? 'Click a return to split the trees round it.' : 'Splits every return of this plot.'}
      status={
        error ||
        status ||
        (list &&
          (list.length
            ? num(list.length) +
              (list.length === 1 ? ' tree · ' : ' trees · ') +
              num(list[list.length - 1].height, 1) +
              '–' +
              num(list[0].height, 1) +
              ' m tall · from ' +
              num(trees.read) +
              ' returns'
            : 'No trees of ' + num(search.minHeight) + ' m or more here.'))
      }
      statusTone={error ? 'warning' : 'default'}
      actions={
        <>
          {(split || status) && (
            <Button size="xs" variant="outline" onClick={trees.clear}>
              {split ? 'Remove trees' : 'Stop'}
            </Button>
          )}
          {!spot && !placed && (
            <Button size="xs" onClick={trees.whole}>
              Find trees
            </Button>
          )}
        </>
      }
    >
      {trees.wholePlot && (
        <SegmentedControl
          label="Where to look"
          size="sm"
          value={spot ? 'spot' : 'plot'}
          options={[
            { value: 'plot', label: 'Whole plot' },
            { value: 'spot', label: 'Around a click' },
          ]}
          onChange={(where) => trees.scope(where === 'plot')}
        />
      )}
      {fields.map(({ label, value, text, min, max, step, set }) => (
        <div key={label} className="space-y-2">
          <div className="flex justify-between gap-2">
            <span>{label}</span>
            <span className="tabular-nums text-muted-foreground">{text}</span>
          </div>
          <Slider
            className="px-1"
            min={min}
            max={max}
            step={step}
            value={[value]}
            thumbLabels={[label]}
            formatValue={() => text}
            onValueChange={([next]) => set(next, false)}
            onValueCommit={([next]) => set(next, placed)}
          />
        </div>
      ))}
    </MapToolPanel>
  )
}
