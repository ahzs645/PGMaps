/** One decision: its options side by side, each priced through the whole trip, with rates of one place folded together. */
import { ArrowLeft, Check, EyeOff, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureCard } from '@/components/ui/disclosure'
import { StyledSelect } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import {
  chooseOption,
  markOption,
  optionName,
  removeDecision,
  removeOption,
  setPrice,
  setStatus,
} from '@/lib/tripOptions/edits'
import { duration, money, shortDate } from '@/lib/tripOptions/format'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { bookingOf, optionKey, partyOf, unitSentence, unitsNeeded } from '@/lib/tripOptions/party'
import {
  decisionApplies,
  decisionStatus,
  findOption,
  type OptionPrice,
  type ResolvedTrip,
} from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { AmountForm } from './AmountForm'
import { whenOf } from './DecisionList'
import { NoteList } from './NoteList'
import { NewOption } from './NewOption'
import { Change, ExternalLinks, Money, YOU, plural, type Edit } from './shared'

export type Sort = 'file' | 'price' | 'total' | 'travel'
const SORTS: Record<Exclude<Sort, 'file'>, (row: OptionPrice) => number> = {
  price: (row) => row.own,
  total: (row) => row.total,
  travel: (row) => row.travelMinutes,
}

export interface Photos {
  load: (paths: string[]) => void
  urlOf: (src: string) => string | undefined
}

/** Rows of one hotel together, each group where its first row falls in the chosen order. */
export function groupRows(rows: OptionPrice[], sort: Sort): OptionPrice[][] {
  const sorted = sort === 'file' ? rows : [...rows].sort((a, b) => SORTS[sort](a) - SORTS[sort](b))
  const groups = new Map<string, OptionPrice[]>()
  for (const row of sorted) {
    const key = row.option.group ?? '\0' + row.option.id
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

export function DecisionPanel({
  trip,
  now,
  decision,
  rows,
  photos,
  focused,
  onFocus,
  edit,
  onBack,
}: {
  trip: TripOptions
  now: ResolvedTrip
  decision: TripDecision
  rows: OptionPrice[]
  photos: Photos
  /** Option picked on the map or in the table. */
  focused: string | null
  onFocus: (id: string | null) => void
  edit: Edit
  onBack: () => void
}) {
  const [sort, setSort] = useState<Sort>('file')
  const [showOut, setShowOut] = useState(false)
  const marks = trip.work.marks[decision.id]
  const status = decisionStatus(trip, decision)
  const chosen = findOption(decision, now.chosen[decision.id])
  const out = rows.filter(({ option }) => marks?.[option.id] === 'out').length
  const groups = groupRows(
    showOut ? rows : rows.filter(({ option, chosen }) => chosen || marks?.[option.id] !== 'out'),
    sort,
  )
  const addedHere = trip.work.decisions.some(({ id }) => id === decision.id)
  const unused = now.unused.filter((item) => item.decision.id === decision.id)

  useEffect(() => {
    if (focused) document.getElementById(`option-${focused}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focused])

  return (
    <>
      <SidebarSection>
        <div className="space-y-3">
          <Button size="sm" variant="ghost" className="-ml-2" onClick={onBack}>
            <ArrowLeft aria-hidden /> All decisions
          </Button>
          <div>
            <h2 className="text-base font-semibold">{decision.title}</h2>
            <p className="text-xs text-muted-foreground">{whenOf(trip, decision)}</p>
          </div>
          {decision.question && <p className="text-sm">{decision.question}</p>}
          {!decisionApplies(decision, now.chosen, now.party) && (
            <InlineAlert>
              This does not apply to the plan as it is
              {decision.onlyForParty && !decision.onlyForParty.includes(now.party) && `, for ${now.party} travelling`}.
            </InlineAlert>
          )}
          {unused.map(({ option, paid }) => (
            <InlineAlert key={option.id} tone="warning" title="A booking is not in this plan">
              {optionName(option)}
              {paid > 0 && `, ${money(paid, trip.currency)} paid`}. Choosing another option does not cancel it.
              {option.cancel && ` ${option.cancel}`}
            </InlineAlert>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={status === 'settled' ? 'outline' : 'default'}
              disabled={status === 'open' && !chosen}
              onClick={() =>
                void edit((t) => setStatus(t, decision.id, status === 'settled' ? 'open' : 'settled', YOU))
              }
            >
              {status === 'settled' ? 'Reopen' : 'Mark settled'}
            </Button>
            {chosen && status === 'open' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void edit((t) => chooseOption(t, decision.id, null, YOU))}
              >
                Clear choice
              </Button>
            )}
            {addedHere && (
              <ConfirmRemoveButton
                label={`Remove ${decision.title}`}
                question="Remove this decision?"
                detail="Its options and notes go with it."
                onConfirm={() => {
                  onBack()
                  void edit((t) => removeDecision(t, decision.id, YOU))
                }}
              />
            )}
          </div>
        </div>
      </SidebarSection>
      <SidebarSection
        title={plural(rows.length, 'option')}
        actions={
          rows.length > 2 && (
            <StyledSelect
              aria-label="Order of the options"
              value={sort}
              onChange={(event) => setSort(event.target.value as Sort)}
            >
              <option value="file">Suggested order</option>
              <option value="price">Lowest price</option>
              <option value="total">Lowest trip total</option>
              <option value="travel">Least travel</option>
            </StyledSelect>
          )
        }
      >
        <div className="space-y-3">
          {groups.map((group) => (
            <OptionGroup
              key={group[0].option.id}
              trip={trip}
              decision={decision}
              rows={group}
              photos={photos}
              focused={focused}
              onFocus={onFocus}
              edit={edit}
            />
          ))}
          {out > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setShowOut(!showOut)}>
              {showOut ? 'Hide ruled out' : `Show ${out} ruled out`}
            </Button>
          )}
          <NewOption trip={trip} decision={decision} edit={edit} onAdded={onFocus} />
        </div>
      </SidebarSection>
      <Considered trip={trip} decision={decision} photos={photos} />
      <SidebarSection title="Notes">
        <NoteList trip={trip} about={decision.id} edit={edit} />
      </SidebarSection>
    </>
  )
}

function OptionGroup({
  trip,
  decision,
  rows,
  photos,
  focused,
  onFocus,
  edit,
}: {
  trip: TripOptions
  decision: TripDecision
  rows: OptionPrice[]
  photos: Photos
  focused: string | null
  onFocus: (id: string | null) => void
  edit: Edit
}) {
  const lead = rows.find((row) => row.chosen) ?? rows[0]
  const { option } = lead
  const [all, setAll] = useState(false)
  const shown =
    all || rows.length < 5 ? rows : rows.filter((row, i) => i < 3 || row.chosen || row.option.id === focused)
  return (
    <div
      className={cn(
        insetBox({ padding: 'none' }),
        'overflow-hidden',
        rows.some((row) => row.chosen) && 'border-primary',
      )}
    >
      <PhotoStrip photos={photos} list={option.photos} />
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold">{option.title}</h3>
          {option.badge && (
            <Badge variant="outline" className="shrink-0">
              {option.badge}
            </Badge>
          )}
        </div>
        {option.summary && <p className="text-xs leading-5 text-muted-foreground">{option.summary}</p>}
        <ul className="divide-y">
          {shown.map((row) => (
            <OptionRow
              key={row.option.id}
              trip={trip}
              decision={decision}
              row={row}
              focused={focused === row.option.id}
              onFocus={onFocus}
              edit={edit}
            />
          ))}
        </ul>
        {shown.length < rows.length && (
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            Show {rows.length - shown.length} more rates
          </Button>
        )}
      </div>
    </div>
  )
}

function OptionRow({
  trip,
  decision,
  row,
  focused,
  onFocus,
  edit,
}: {
  trip: TripOptions
  decision: TripDecision
  row: OptionPrice
  focused: boolean
  onFocus: (id: string | null) => void
  edit: Edit
}) {
  const { option, chosen, own, paid, change, travelChange } = row
  const party = partyOf(trip)
  const needed = unitsNeeded(trip, decision, option)
  const booked = bookingOf(trip, decision.id, option)
  const key = optionKey(decision.id, option.id)
  const seen = trip.work.prices[key]?.[party]
  // Local taxes are always a guess: only say so of the room when it was priced for another number of people.
  const estimate = row.estimate && party !== trip.party
  const [pricing, setPricing] = useState(false)
  const mark = trip.work.marks[decision.id]?.[option.id]
  const added = trip.work.options[decision.id]?.some(({ id }) => id === option.id)
  const setMark = (next: 'shortlist' | 'out') =>
    void edit((t) => markOption(t, decision.id, option.id, mark === next ? null : next, YOU))
  const details = !!(option.facts?.length || option.links?.length || option.cancel || option.note || option.checked)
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
              <Money amount={own} currency={trip.currency} />
            </span>
            {chosen ? (
              <span className="text-muted-foreground">in the plan</span>
            ) : (
              <span>
                <Change amount={change} currency={trip.currency} /> {!!change && 'for the trip'}
              </span>
            )}
            {needed && <span className="text-muted-foreground">{unitSentence(needed)}</span>}
            {!!travelChange && (
              <span className="text-muted-foreground">
                {duration(travelChange)} {travelChange > 0 ? 'more' : 'less'} travel
              </span>
            )}
          </p>
          <p className="mt-1 flex flex-wrap gap-1 empty:hidden">
            {estimate && <Badge tone="warning">Estimate for {party}</Badge>}
            {booked && <Badge tone="success">Booked</Badge>}
            {paid > 0 && <Badge>{money(paid, trip.currency)} paid</Badge>}
            {mark === 'shortlist' && <Badge tone="info">Shortlist</Badge>}
            {mark === 'out' && <Badge>Ruled out</Badge>}
          </p>
        </div>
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
      </div>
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
        {details && (
          <Button size="xs" variant="ghost" aria-expanded={focused} onClick={() => onFocus(focused ? null : option.id)}>
            {focused ? 'Less' : 'Details'}
          </Button>
        )}
        {(party !== trip.party || seen) && !booked && (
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
          fields={[{ label: `Price seen for ${party} (${trip.currency})`, value: '' }]}
          action="Save price"
          onSave={([amount]) => edit((t) => setPrice(t, key, amount, YOU))}
          onClose={() => setPricing(false)}
        />
      )}
      {focused && details && (
        <div className="space-y-2 text-xs">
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
          {option.checked && <p className="text-muted-foreground">Price seen {shortDate(option.checked)}.</p>}
        </div>
      )}
    </li>
  )
}

function PhotoStrip({ photos, list }: { photos: Photos; list?: { src: string; title: string; credit?: string }[] }) {
  const { load, urlOf } = photos
  const wanted = useMemo(() => (list ?? []).slice(0, 8), [list])
  useEffect(() => {
    if (wanted.length) load(wanted.map(({ src }) => src))
  }, [wanted, load])
  const ready = wanted.flatMap((photo) => {
    const url = urlOf(photo.src)
    return url ? [{ ...photo, url }] : []
  })
  if (!ready.length) return null
  return (
    <div className="flex snap-x gap-0.5 overflow-x-auto" tabIndex={0} role="group" aria-label="Photos">
      {ready.map(({ src, title, credit, url }) => (
        <img
          key={src}
          src={url}
          alt={title}
          title={[title, credit].filter(Boolean).join(' · ')}
          loading="lazy"
          referrerPolicy="no-referrer"
          className={cn('h-32 shrink-0 snap-start object-cover', ready.length > 1 ? 'w-44' : 'w-full')}
        />
      ))}
    </div>
  )
}

function Considered({ trip, decision, photos }: { trip: TripOptions; decision: TripDecision; photos: Photos }) {
  const [open, setOpen] = useState(false)
  if (!decision.considered?.length) return null
  return (
    <SidebarSection>
      <DisclosureCard
        title="Also looked at"
        summary={`${decision.considered.length} without a price for these dates`}
        open={open}
        onOpenChange={setOpen}
        help="Places from earlier research. Add one as an option above once you have a price for the dates."
      >
        {open && (
          <ul className="divide-y">
            {decision.considered.map((item) => (
              <li key={item.title + (item.url ?? '')} className="space-y-1 py-2 text-xs">
                <PhotoStrip photos={photos} list={item.photos?.slice(0, 3)} />
                <p className="flex justify-between gap-2">
                  <span className="font-medium">{item.title}</span>
                  {item.price !== undefined && <Money amount={item.price} currency={trip.currency} />}
                </p>
                {item.per && <p className="text-muted-foreground">Per {item.per}</p>}
                {item.note && <p className="text-muted-foreground">{item.note}</p>}
                {item.url && <ExternalLinks links={[{ title: 'Open listing', url: item.url }]} />}
              </li>
            ))}
          </ul>
        )}
      </DisclosureCard>
    </SidebarSection>
  )
}
