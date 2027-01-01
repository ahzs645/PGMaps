/** A plan for each traveller: what they come to together, and the mix put among the options. */
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FormField, StyledSelect } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { shown } from '@/lib/tripOptions/currency'
import { addOption, chooseOption, optionName } from '@/lib/tripOptions/edits'
import { mixOption, mixParts, mixable } from '@/lib/tripOptions/mix'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { compareOptions, tripDecisions, type OptionPrice } from '@/lib/tripOptions/resolve'
import { foundPrice, optionFit } from '@/lib/tripOptions/rules'
import { cn } from '@/lib/utils'
import { Change, Money, YOU, type Edit } from './shared'

export const canMix = (decision: TripDecision, people: number) =>
  people > 1 && decision.options.filter(mixable).length > 1

/** What a saved mix is told by: the same people on the same plans. */
const signOf = ({ title, detail }: { title: string; detail?: string }) => `${title}|${detail ?? ''}`

export function MixPicker({
  trip,
  decision,
  rows,
  people,
  edit,
  onAdded,
}: {
  trip: TripOptions
  decision: TripDecision
  /** The options to pick from, as filtered. */
  rows: OptionPrice[]
  people: number
  edit: Edit
  /** The option the mix became. */
  onAdded: (id: string) => void
}) {
  const single = useMemo(() => decision.options.filter(mixable), [decision])
  // What only some can get comes after what anybody can.
  const offered = rows
    .filter(({ option }) => mixable(option))
    .sort((a, b) => Number(!!a.option.ifYouHave) - Number(!!b.option.ifYouHave) || a.own - b.own)
  const [picks, setPicks] = useState<string[]>(() => {
    const first = (single.find(({ badge }) => badge) ?? offered[0]?.option ?? single[0]).id
    return Array.from({ length: people }, () => first)
  })
  const [error, setError] = useState('')
  const parts = useMemo(() => mixParts(decision, picks.slice(0, people)), [decision, picks, people])
  const worked = useMemo(() => {
    const mix = mixOption(trip, decision, parts)
    const known = decision.options.find((option) => signOf(option) === signOf(mix))
    const alone = parts.length === 1 ? parts[0].option : undefined
    const added = alone || known ? { trip, option: (alone ?? known)! } : addOption(trip, decision.id, mix, YOU)
    const [row] = compareOptions(added.trip, { ...decision, options: [added.option] })
    return { mix, row, there: alone ?? known }
  }, [trip, decision, parts])
  const { mix, row, there } = worked
  const eachOf = ({ own }: OptionPrice) => shown(trip, own / people)

  const save = async (take: boolean) => {
    let id = there?.id ?? ''
    await edit((now) => {
      const decided = tripDecisions(now).find((item) => item.id === decision.id) ?? decision
      const made = there ? { trip: now, option: there } : addOption(now, decided.id, mix, YOU)
      id = made.option.id
      return take ? chooseOption(made.trip, decided.id, id, YOU) : made.trip
    }).then(
      () => onAdded(id),
      (problem: Error) => setError(problem.message),
    )
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Not everyone needs the same. Two networks between you also means one of you still has signal when the other
          has none.
        </p>
        {Array.from({ length: people }, (_, person) => (
          <FormField key={person} label={`Person ${person + 1}`}>
            <StyledSelect
              value={picks[person] ?? picks[0]}
              onChange={(event) => {
                const next = Array.from({ length: people }, (_, i) => picks[i] ?? picks[0])
                next[person] = event.target.value
                setPicks(next)
              }}
            >
              {!offered.some(({ option }) => option.id === (picks[person] ?? picks[0])) && (
                <option value={picks[person] ?? picks[0]}>
                  {optionName(single.find(({ id }) => id === (picks[person] ?? picks[0])) ?? single[0])}
                </option>
              )}
              {offered.map((item) => (
                <option key={item.option.id} value={item.option.id}>
                  {eachOf(item)} · {optionName(item.option)}
                  {item.option.ifYouHave ? ` · if you have ${item.option.ifYouHave}` : ''}
                </option>
              ))}
            </StyledSelect>
          </FormField>
        ))}
        <Button
          size="sm"
          variant="ghost"
          disabled={parts.length === 1}
          onClick={() => setPicks(picks.map(() => picks[0]))}
        >
          Everyone as person 1
        </Button>
      </div>
      <section aria-label="Together" className={cn(insetBox({ padding: 'none' }), 'space-y-3 p-3 text-xs')}>
        <div>
          <p className="text-lg font-semibold" data-testid="mix-total">
            <Money trip={trip} amount={row.own} />
          </p>
          <p className="text-muted-foreground">
            {[foundPrice(trip, row.option), `for ${people}`].filter(Boolean).join(' ')} ·{' '}
            {row.chosen ? 'in the plan' : <Change trip={trip} amount={row.change} />}
          </p>
        </div>
        <ul className="space-y-1">
          {parts.map(({ option, people: many }) => (
            <li key={option.id}>
              <span className="font-medium">{many} ×</span> {optionName(option)}
            </li>
          ))}
        </ul>
        <dl className="space-y-1">
          {optionFit(trip, decision, row.option).map(({ need, ok, words }) => (
            <div key={need.id} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{need.wish ? `${need.label}, for somebody` : need.label}</dt>
              <dd>
                <Badge tone={ok ? 'success' : need.wish ? 'neutral' : 'warning'}>{words}</Badge>
              </dd>
            </div>
          ))}
          {row.option.facts?.slice(0, 5).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{label}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={row.chosen} onClick={() => void save(true)}>
            {row.chosen ? 'In the plan' : 'Use this'}
          </Button>
          {!there && (
            <Button size="sm" variant="outline" onClick={() => void save(false)}>
              Keep it to compare
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}
