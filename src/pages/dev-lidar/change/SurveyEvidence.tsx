import { SegmentedControl } from '@/components/ui/segmented-control'
import { flights, type Tile, type View } from './surveys'
import { heightComparison, tileStand, type Inspection } from './tileStand'

export function SurveyEvidence({
  tile,
  views,
  labels,
  inspect,
  change,
  canCompare,
}: {
  tile: Tile
  views: View[]
  labels: string[]
  inspect: Inspection
  change?: (value: Inspection) => void
  canCompare: boolean
}) {
  const both = views.length === 2 && views.every((v) => v.surface === 'trees' || v.surface === 'landscape')
  return (
    <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
      {both && (
        <p className="font-medium text-foreground">
          {views[0].flight === views[1].flight
            ? 'Both views use the same LiDAR sample.'
            : 'Each view uses a different LiDAR survey.'}
        </p>
      )}
      <p>
        Dots show sampled returns at least 0.5 m above ground within the 200 m tile. Nearby branches and terrain can
        hide them.
      </p>
      {change ? (
        <SegmentedControl
          label="Inspect LiDAR coverage"
          value={inspect}
          onChange={change}
          size="sm"
          options={[
            { value: 'returns', label: 'All dots' },
            { value: 'crowns', label: 'Crown gaps' },
            { value: 'owners', label: 'Tree IDs' },
            {
              value: 'change',
              label: 'Height change',
              disabled: !canCompare,
              title: 'Compare two different LiDAR surveys',
            },
          ]}
        />
      ) : (
        <p>Choose Native to inspect crown coverage.</p>
      )}
      {inspect === 'owners' && (
        <>
          {views.map((view, i) => {
            if (view.surface !== 'trees' && view.surface !== 'landscape') return null
            const { assigned, ambiguous } = tileStand(tile.scans[view.flight], view).assignment()
            return (
              <p key={i} className="tabular-nums text-foreground">
                {labels[i]} · {assigned.toLocaleString('en-US')} assigned · {ambiguous.toLocaleString('en-US')} near
                ties
              </p>
            )
          })}
          <p>
            Each tall dot can belong to one crown. Height and distance to the peak resolve overlaps. Grey includes low
            points, gaps and near ties. IDs apply only within one model before simulation.
          </p>
        </>
      )}
      {inspect === 'change' && (
        <>
          {views.map(({ flight }, i) => (
            <p key={i} className="text-foreground tabular-nums">
              {labels[i]} · {flights[flight].label} · {heightComparison(tile, flight).count.toLocaleString('en-US')}{' '}
              higher returns
            </p>
          ))}
          <p>
            Highlighted dots are at least 5 m above the other survey’s maximum in the same 1 m cell. Grey includes
            missing comparisons. Survey density and alignment can affect the difference.
          </p>
        </>
      )}
      {inspect === 'crowns' && (
        <>
          {views.map((view, i) => {
            if (view.surface !== 'trees' && view.surface !== 'landscape') return null
            const stand = tileStand(tile.scans[view.flight], view)
            const { tall, outside, unsupported } = stand.evidence()
            return (
              <div key={i} className="tabular-nums">
                <p className="font-medium text-foreground">
                  {labels[i]} · {flights[view.flight].label}
                </p>
                <p>
                  {outside.toLocaleString('en-US')} of {tall.toLocaleString('en-US')} tall returns outside crowns
                </p>
                <p>
                  {unsupported} of {stand.trees.length} crowns without a tall return
                </p>
              </div>
            )
          })}
          <p>
            This checks horizontal overlap above 5 m before simulated mortality. A return can fall inside more than one
            crown.
          </p>
        </>
      )}
      {inspect !== 'returns' && <p>Only trees in the study tile are shown.</p>}
    </div>
  )
}
