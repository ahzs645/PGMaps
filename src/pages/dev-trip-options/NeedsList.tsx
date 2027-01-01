/** What each person needs from the options of a decision, worked out from the trip. The amounts can be changed. */
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { setNeed } from '@/lib/tripOptions/edits'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { needAmount, tripFacts } from '@/lib/tripOptions/rules'
import { DraftField } from '../trips/DraftField'
import { YOU, type Edit } from './shared'

export function NeedsList({ trip, decision, edit }: { trip: TripOptions; decision: TripDecision; edit: Edit }) {
  if (!decision.needs?.length) return null
  const facts = tripFacts(trip)
  return (
    <div className="space-y-2 text-xs">
      {decision.needs.map((need) => {
        if (need.amount === undefined)
          return (
            <p key={need.id}>
              <span className="font-medium">{need.label}</span>{' '}
              <span className="text-muted-foreground">{need.wish ? 'would be nice' : 'needed'}</span>
            </p>
          )
        const fact = facts.find(({ id }) => id === need.per)
        const one = need.per === 'people' ? 'person' : fact?.label.replace(/s\b/, '')
        const per = !fact ? '' : (need.every ?? 1) === 1 ? ` a ${one}` : ` for every ${need.every} ${fact.label}`
        const all = needAmount(trip, need)
        return (
          <FormField
            key={need.id}
            label={`${need.label}${need.unit ? `, ${need.unit}` : ''}${per}`}
            hint={fact ? `${all} ${need.unit ?? ''} for ${fact.value} ${fact.label}.` : undefined}
          >
            <DraftField
              className={FORM_INPUT_CLASS}
              inputMode="decimal"
              value={String(need.amount)}
              onCommit={(text) => {
                const amount = Number(text)
                if (text.trim() && amount >= 0 && amount !== need.amount)
                  void edit((t) => setNeed(t, decision.id, need.id, amount, YOU))
              }}
            />
          </FormField>
        )
      })}
    </div>
  )
}
