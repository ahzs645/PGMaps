import { Button } from '@/components/ui/button'
import { ListState } from '@/components/ui/result-list'
import { AirphotoYears } from '@/components/airphotos/AirphotoYears'
import { useAirphotosAt } from '@/components/airphotos/useAirphotos'
import { CENTROIDS_CREDIT } from '@/lib/airphotos/reads'
import { addCrossingSighting } from '../edits'
import type { Plan } from '../plan'
import type { SightingState } from './dating'
import { airphotoReference, airphotoSighting } from './airphotoSighting'
import type { CrossingRecord } from './record'

const MARKS: { state: SightingState; label: string }[] = [
  { state: 'present', label: 'There' },
  { state: 'absent', label: 'Not there' },
  { state: 'unclear', label: 'Cannot tell' },
]

/**
 * The province's air photo frames over the crossing's point, a year at a time, read on the reviewer's
 * click; the reviewer marks what each picture shows and the mark is a dated sighting. Nothing is read
 * or added by itself.
 */
export function CrossingAirphotos({
  record,
  edit,
}: {
  record: CrossingRecord
  edit: (change: (plan: Plan) => Plan) => void
}) {
  const point = record.at?.point ?? null
  const { state, load } = useAirphotosAt(point)
  if (!point) return null
  const marked = new Map((record.sightings ?? []).map((s) => [s.reference ?? '', s.state]))
  return (
    <div className="space-y-1" data-testid="crossing-airphotos">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium">Historic air photos</p>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={state.status === 'loading'}>
          {state.status === 'done' ? 'Read again' : 'Read air photos'}
        </Button>
      </div>
      <p className="text-2xs text-muted-foreground">
        The frames whose estimated footprint holds the crossing, the best of each year. Mark what each shows: the marks
        date the crossing below. {CENTROIDS_CREDIT}, read live.
      </p>
      <ListState
        loading={state.status === 'loading'}
        loadingLabel="Reading frames…"
        error={state.status === 'error' ? state.error : null}
        errorTitle="DataBC did not answer"
        empty={state.status === 'done' && state.years.length === 0}
        emptyLabel="No catalogued frame’s estimated footprint holds this point."
      >
        {state.status === 'done' && (
          <AirphotoYears
            years={state.years}
            point={point}
            placed={state.placed}
            actions={(shown) => {
              const was = marked.get(airphotoReference(shown))
              return (
                <div
                  className="flex flex-wrap items-center gap-1"
                  role="group"
                  aria-label="The crossing in this picture"
                >
                  {MARKS.map((m) => (
                    <Button
                      key={m.state}
                      size="sm"
                      variant={was === m.state ? 'default' : 'outline'}
                      aria-pressed={was === m.state}
                      disabled={was !== undefined}
                      onClick={() => edit((p) => addCrossingSighting(p, record.key, airphotoSighting(shown, m.state)))}
                    >
                      {m.label}
                    </Button>
                  ))}
                  {was !== undefined && (
                    <span className="text-2xs text-muted-foreground">Marked; remove it under When it was built.</span>
                  )}
                </div>
              )
            }}
          />
        )}
      </ListState>
    </div>
  )
}
