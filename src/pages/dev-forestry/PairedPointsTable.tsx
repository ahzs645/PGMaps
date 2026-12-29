/**
 * Points paired in the photo and on the plan: what to do next, the solve, and its result. The table is the shared one
 * (`PointPairsTable`); the marks are on the photo (`PhotoWithOverlays`, `showPairs`).
 */
import { Crosshair, Trash2, Undo2 } from 'lucide-react'

import { PointPairsTable } from '@/components/photo-matching/PointPairs'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { pairResiduals, worstCheckPoint } from '@/lib/photoMatching/pairResiduals'

import { controlSolveSuspect } from './photoQueue'
import type { FieldPhotoState } from './useFieldPhoto'

const NOTE = 'text-xs leading-5 text-muted-foreground'

export function PairedPointsTable({
  photo,
  placing,
  onPlacing,
  canPick,
}: {
  photo: FieldPhotoState
  /** Whether the next click on the photo places a point. */
  placing: boolean
  onPlacing: (placing: boolean) => void
  /** False when the plan cannot be asked for a click. */
  canPick: boolean
}) {
  const solve = photo.controlSolve
  const rows = pairResiduals(photo.pairs, photo.pairsOff, solve)
  const on = rows.filter((row) => row.on).length
  const check = worstCheckPoint(rows)
  return (
    <div className="space-y-2" aria-label="Pair points">
      <p className={NOTE}>
        Pair the same spot in the photo and on the plan. One landmark offers a starting camera. With {photo.pairsNeeded}{' '}
        or more, solve the angles together. Turn a pair off to keep it as a check point.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={placing ? 'default' : 'outline'}
          touchSize="default"
          disabled={!canPick}
          aria-pressed={placing}
          onClick={() => onPlacing(!placing)}
        >
          <Crosshair className="h-4 w-4" />
          {placing ? 'Click a spot in the photo…' : 'Place a point'}
        </Button>
        <Button
          type="button"
          size="sm"
          touchSize="default"
          disabled={on < photo.pairsNeeded || !!photo.toolsBusy}
          onClick={() => void photo.solveFromPoints()}
        >
          Solve from {on} point{on === 1 ? '' : 's'}
        </Button>
        {photo.undoPairs && (
          <Button type="button" variant="ghost" size="sm" touchSize="default" onClick={photo.undoPairs}>
            <Undo2 className="h-4 w-4" />
            Undo
          </Button>
        )}
        {rows.length > 0 && (
          <Button type="button" variant="ghost" size="sm" touchSize="default" onClick={photo.clearPairs}>
            <Trash2 className="h-4 w-4" />
            Clear
          </Button>
        )}
      </div>
      {photo.pendingPixel && (
        <p className="text-xs text-warning-foreground">
          The spot marked “?” is not paired yet: place it again, then click the plan.
        </p>
      )}
      <PointPairsTable rows={rows} onSwitch={photo.setPairOn} onRemove={photo.removePair} />
      {solve && controlSolveSuspect(solve) && (
        <InlineAlert tone="warning">
          This camera looks wrong: it rolls {Math.round(solve.pose.roll)}° or moved far from the photo’s GPS. Check that
          each pair is the same spot in the photo and on the plan, and remove any that are not.
        </InlineAlert>
      )}
      {solve && (
        <p className="text-xs leading-5 text-foreground" role="status">
          Solved from {solve.pairs.length} points
          {solve.start === 'closed-form' ? ' (started from the points alone)' : ''}: heading{' '}
          {solve.pose.bearing.toFixed(1)}°, pitch {solve.pose.pitch.toFixed(1)}°, roll {solve.pose.roll.toFixed(1)}°;
          moved {Math.round(Math.hypot(solve.shift.east, solve.shift.north))} m across and {Math.round(solve.shift.up)}{' '}
          m up; {solve.rmsPx.toFixed(1)} px RMS
          {solve.heldOutMetresMax !== null
            ? `; worst point held out ${Math.round(solve.heldOutMetresMax)} m on the ground`
            : '; add points to measure each one held out'}
          {check
            ? `; worst check point ${check.px.toFixed(1)} px${check.meters !== null ? `, ${Math.round(check.meters)} m` : ''}`
            : ''}
          .
        </p>
      )}
    </div>
  )
}
