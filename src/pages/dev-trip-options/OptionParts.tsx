/** One option in its pieces, for the cards beside the map and the table that compares them. */
import { Check, EyeOff, Star } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { asFound, shown } from '@/lib/tripOptions/currency'
import { chooseOption, markOption, optionName, removeOption, setPrice } from '@/lib/tripOptions/edits'
import { duration, shortDate } from '@/lib/tripOptions/format'
import type { TripDecision, TripOption, TripOptions } from '@/lib/tripOptions/model'
import {
  bookingOf,
  groupsOf,
  optionKey,
  partyOf,
  priceKey,
  sleepsOf,
  unitSentence,
  unitsNeeded,
} from '@/lib/tripOptions/party'
import type { StayReach } from '@/lib/tripOptions/places'
import { findOption, type OptionPrice } from '@/lib/tripOptions/resolve'
import { optionFit, workRule } from '@/lib/tripOptions/rules'
import { cn } from '@/lib/utils'
import { AmountForm } from './AmountForm'
import { ReachList, ReachWords } from './ReachWords'
import { Change, ExternalLinks, Money, YOU, type Edit } from './shared'
import { VoteButtons } from './Votes'

export const hasDetails = (option: TripOption, far: StayReach | undefined) =>
  !!(
    option.facts?.length ||
    option.links?.length ||
    option.cancel ||
    option.note ||
    option.checked ||
    option.rules ||
    far
  )

export function ChooseButton({
  decision,
  option,
  chosen,
  edit,
}: {
  decision: TripDecision
  option: TripOption
  chosen: boolean
  edit: Edit
}) {
  return (
    <Button
      size="sm"
      variant={chosen ? 'secondary' : 'outline'}
      disabled={chosen}
      onClick={() => void edit((t) => chooseOption(t, decision.id, option.id, YOU))}
    >
      {chosen ? (
        <>
          <Check aria-hidden /> Chosen
        </>
      ) : (
        'Choose'
      )}
    </Button>
  )
}

/** Shortlist, rule out, set a price and remove. */
export function OptionActions({
  trip,
  decision,
  option,
  chosen,
  edit,
  children,
}: {
  trip: TripOptions
  decision: TripDecision
  option: TripOption
  chosen: boolean
  edit: Edit
  children?: ReactNode
}) {
  const party = partyOf(trip)
  const booked = bookingOf(trip, decision.id, option)
  const key = optionKey(decision.id, option.id)
  const seen = trip.work.prices[key]?.[priceKey(groupsOf(trip), sleepsOf(trip, option))]
  const [pricing, setPricing] = useState(false)
  const mark = trip.work.marks[decision.id]?.[option.id]
  const added = trip.work.options[decision.id]?.some(({ id }) => id === option.id)
  const setMark = (next: 'shortlist' | 'out') =>
    void edit((t) => markOption(t, decision.id, option.id, mark === next ? null : next, YOU))
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-pressed={mark === 'shortlist'}
          aria-label={`Shortlist ${optionName(option)}`}
          title="Shortlist"
          onClick={() => setMark('shortlist')}
        >
          <Star className={cn(mark === 'shortlist' && 'fill-current')} />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-pressed={mark === 'out'}
          aria-label={`Rule out ${optionName(option)}`}
          title="Rule out"
          disabled={chosen}
          onClick={() => setMark('out')}
        >
          <EyeOff />
        </Button>
        <VoteButtons {...{ trip, edit }} about={`option/${decision.id}/${option.id}`} title={optionName(option)} />
        {children}
        {!booked && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => (seen ? void edit((t) => setPrice(t, key, null, YOU)) : setPricing(true))}
          >
            {seen ? `Forget price for ${party}` : `Set price for ${party}`}
          </Button>
        )}
        {added && (
          <ConfirmRemoveButton
            label={`Remove ${optionName(option)}`}
            question="Remove this option?"
            onConfirm={() => void edit((t) => removeOption(t, decision.id, option.id, YOU))}
          />
        )}
      </div>
      {pricing && (
        <AmountForm
          trip={trip}
          fields={[{ label: `Price seen for ${party}`, value: '' }]}
          action="Save price"
          onSave={([amount], currency) => edit((t) => setPrice(t, key, amount, YOU, { currency }))}
          onClose={() => setPricing(false)}
        />
      )}
    </>
  )
}

/** Everything else known of it. */
export function OptionDetails({
  trip,
  decision,
  option,
  far,
  onTravel,
}: {
  trip: TripOptions
  decision: TripDecision
  option: TripOption
  far: StayReach | undefined
  onTravel: (from: string, to: string) => void
}) {
  if (!hasDetails(option, far)) return null
  const base = findOption(decision, option.basedOn)
  return (
    <div className="space-y-2 text-xs">
      {option.rules && (
        <ul>
          {option.rules.map((rule) => (
            <li key={rule.label}>
              <span className="text-muted-foreground">{rule.label}:</span> {workRule(trip, rule).words}
            </li>
          ))}
        </ul>
      )}
      {far && <ReachList reach={far} onWay={option.place ? (to) => onTravel(option.place ?? '', to) : undefined} />}
      {!!option.facts?.length && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {option.facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {option.cancel && <p>{option.cancel}</p>}
      {option.note && <p className="text-muted-foreground">{option.note}</p>}
      {option.links && <ExternalLinks links={option.links} />}
      {base && (
        <p className="text-muted-foreground">
          The days, fares and meals of the plan are worked out for {base.title}. With this one they may differ.
        </p>
      )}
      {option.checked && <p className="text-muted-foreground">Price seen {shortDate(option.checked)}.</p>}
    </div>
  )
}

export function OptionRow({
  trip,
  decision,
  row,
  focused,
  onFocus,
  far,
  onTravel,
  edit,
}: {
  trip: TripOptions
  decision: TripDecision
  row: OptionPrice
  focused: boolean
  onFocus: (id: string | null) => void
  far: StayReach | undefined
  onTravel: (from: string, to: string) => void
  edit: Edit
}) {
  const { option, chosen, own, paid, change, travelChange } = row
  const party = partyOf(trip)
  const needed = unitsNeeded(trip, decision, option)
  const booked = bookingOf(trip, decision.id, option)
  const key = optionKey(decision.id, option.id)
  const seen = trip.work.prices[key]?.[priceKey(groupsOf(trip), sleepsOf(trip, option))]
  const found = seen && asFound(trip, seen.amount, seen)
  const listed = option.costs?.flatMap((cost) => asFound(trip, cost.amount, cost) || []) ?? []
  const fits = optionFit(trip, decision, option)
  // Local taxes are always a guess: only say so of the room when it was priced for another number of people.
  const estimate = row.estimate && party !== trip.party
  const mark = trip.work.marks[decision.id]?.[option.id]
  return (
    <li
      id={`option-${option.id}`}
      data-testid={`option-${option.id}`}
      className={cn('space-y-2 py-2.5 last:pb-0', mark === 'out' && 'opacity-60')}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 text-xs">
          {option.detail && <p className="font-medium text-foreground">{option.detail}</p>}
          <p className="flex flex-wrap gap-x-2">
            <span className="font-semibold">
              <Money trip={trip} amount={own} />
            </span>
            {chosen ? (
              <span className="text-muted-foreground">in the plan</span>
            ) : (
              <span>
                <Change trip={trip} amount={change} /> {!!change && 'for the trip'}
              </span>
            )}
            {needed && <span className="text-muted-foreground">{unitSentence(needed)}</span>}
            {far && <ReachWords reach={far} />}
            {!!travelChange && (
              <span className="text-muted-foreground">
                {duration(travelChange)} {travelChange > 0 ? 'more' : 'less'} travel
              </span>
            )}
          </p>
          <p className="mt-1 flex flex-wrap gap-1 empty:hidden">
            {estimate && <Badge tone="warning">Estimate for {party}</Badge>}
            {booked && <Badge tone="success">Booked</Badge>}
            {fits
              .filter(({ need, ok }) => !need.wish || ok)
              .map(({ need, ok, words }) => (
                <Badge key={need.id} tone={need.wish ? 'info' : ok ? 'success' : 'warning'}>
                  {typeof option.gives?.[need.id] === 'boolean' ? need.label : words}
                </Badge>
              ))}
            {(found || !!listed.length) && <Badge>Found as {found || listed.join(' + ')}</Badge>}
            {paid > 0 && <Badge>{shown(trip, paid)} paid</Badge>}
            {mark === 'shortlist' && <Badge tone="info">Shortlist</Badge>}
            {mark === 'out' && <Badge>Ruled out</Badge>}
          </p>
        </div>
        <ChooseButton decision={decision} option={option} chosen={chosen} edit={edit} />
      </div>
      <OptionActions trip={trip} decision={decision} option={option} chosen={chosen} edit={edit}>
        {hasDetails(option, far) && (
          <Button size="xs" variant="ghost" aria-expanded={focused} onClick={() => onFocus(focused ? null : option.id)}>
            {focused ? 'Less' : 'Details'}
          </Button>
        )}
      </OptionActions>
      {focused && <OptionDetails trip={trip} decision={decision} option={option} far={far} onTravel={onTravel} />}
    </li>
  )
}
