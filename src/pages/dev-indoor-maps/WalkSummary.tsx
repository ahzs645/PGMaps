import type { FurthestPair } from './campusStatsTypes'
import { cautions, climbText, metresText, placeName, placeWhere, timeText } from './campusStatsView'

/** A long walk in words: its length, then both ends. */
export function WalkSummary({ walk }: { walk: FurthestPair }) {
  return (
    <div className="space-y-3">
      <div>
        <div className="text-xl font-semibold tabular-nums">
          {metresText(walk.metres)} · {timeText(walk.seconds)}
        </div>
        <div className="text-xs text-muted-foreground">{[climbText(walk), ...cautions(walk)].join(' · ')}</div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {(['from', 'to'] as const).map((end) => {
          const place = walk[end]
          return (
            <div key={end} className="contents">
              <dt className="text-muted-foreground">{end === 'from' ? 'From' : 'To'}</dt>
              <dd className="min-w-0">
                {placeName(place)}
                <span className="block text-xs text-muted-foreground">{placeWhere(place)}</span>
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
