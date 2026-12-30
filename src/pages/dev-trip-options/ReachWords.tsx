/** How far a stay is from the places people want to go to: the average, and each place on asking. */
import { duration } from '@/lib/tripOptions/format'
import type { StayReach } from '@/lib/tripOptions/places'
import { plural } from './shared'

export function ReachWords({ reach }: { reach: StayReach }) {
  return (
    <span className="text-muted-foreground">
      {duration(reach.average)} on average to {plural(reach.to.length, 'place')}
    </span>
  )
}

export function ReachList({ reach, onWay }: { reach: StayReach; onWay?: (to: string) => void }) {
  return (
    <div>
      <p className="font-medium">One way from here</p>
      <ul>
        {reach.to.map(({ id, name, minutes, how, by }) => (
          <li key={id}>
            <button
              type="button"
              disabled={!onWay}
              className="flex w-full justify-between gap-3 py-0.5 text-left enabled:hover:underline"
              onClick={() => onWay?.(id)}
            >
              <span className="min-w-0 truncate">
                {name}
                {how === 'near' && by && <span className="text-muted-foreground"> by {by}</span>}
              </span>
              <span className="shrink-0 tabular-nums">
                {how === 'known' ? '' : 'about '}
                {duration(minutes)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
