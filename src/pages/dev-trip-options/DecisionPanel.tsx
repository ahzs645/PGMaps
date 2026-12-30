/** One decision: its options side by side, each priced through the whole trip, with rates of one place folded together. */
import { ArrowLeft, Maximize2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureCard } from '@/components/ui/disclosure'
import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { shown } from '@/lib/tripOptions/currency'
import { chooseOption, optionName, removeDecision, setStatus } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { areaOf, staysByReach, wantedPlaces, type StayReach } from '@/lib/tripOptions/places'
import { unmetNeeds } from '@/lib/tripOptions/rules'
import {
  decisionApplies,
  decisionStatus,
  findOption,
  type OptionPrice,
  type ResolvedTrip,
} from '@/lib/tripOptions/resolve'
import { useIsMobile } from '@/hooks/useIsMobile'
import { cn } from '@/lib/utils'
import { CompareTable } from './CompareTable'
import { RatesUsed, ShownIn } from './CurrencyControls'
import { whenOf } from './DecisionList'
import { NoteList } from './NoteList'
import { NeedsList } from './NeedsList'
import { NewOption } from './NewOption'
import { OptionRow } from './OptionParts'
import { ExternalLinks, Money, YOU, plural, type Edit } from './shared'

export type Sort = 'file' | 'price' | 'total' | 'travel' | 'near'
const SORTS: Record<Exclude<Sort, 'file' | 'near'>, (row: OptionPrice) => number> = {
  price: (row) => row.own,
  total: (row) => row.total,
  travel: (row) => row.travelMinutes,
}

export interface Photos {
  load: (paths: string[]) => void
  urlOf: (src: string) => string | undefined
}

/** Rows of one hotel together, each group where its first row falls in the chosen order. */
export function groupRows(rows: OptionPrice[], sort: Sort, far?: Map<string, StayReach>): OptionPrice[][] {
  const by =
    sort === 'near'
      ? (row: OptionPrice) => far?.get(row.option.id)?.average ?? 1e6
      : sort === 'file'
        ? null
        : SORTS[sort]
  const sorted = by ? [...rows].sort((a, b) => by(a) - by(b)) : rows
  const groups = new Map<string, OptionPrice[]>()
  for (const row of sorted) {
    const key = row.option.group ?? '\0' + row.option.id
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

/** Many options told apart by their facts and nowhere on the map: a table with room for them, not a column of cards. */
export const opensWide = ({ options }: TripDecision) =>
  options.length > 4 && options.some(({ facts }) => facts?.length) && !options.some(({ at }) => at)

/** Beside the map as cards, or `wide` in a dialog: a table, and cards again on a phone. */
export function DecisionPanel({
  wide = false,
  onCompare,
  trip,
  now,
  decision,
  rows,
  photos,
  focused,
  onFocus,
  edit,
  onBack,
  onTravel,
  onPlaces,
  onRates,
}: {
  wide?: boolean
  /** Opens the options in the dialog. */
  onCompare?: () => void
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
  onTravel: (from: string, to: string) => void
  onPlaces: (area: string) => void
  onRates: () => void
}) {
  const [sort, setSort] = useState<Sort>('file')
  const [showOut, setShowOut] = useState(false)
  const marks = trip.work.marks[decision.id]
  const status = decisionStatus(trip, decision)
  const chosen = findOption(decision, now.chosen[decision.id])
  const out = rows.filter(({ option }) => marks?.[option.id] === 'out').length
  const [fitting, setFitting] = useState(false)
  const far = useMemo(() => staysByReach(trip, decision), [trip, decision])
  const area = decision.kind === 'stay' ? areaOf(trip, decision) : undefined
  const wanted = area ? wantedPlaces(trip, area) : []
  const visible = rows.filter(
    ({ option, chosen }) =>
      chosen || ((showOut || marks?.[option.id] !== 'out') && (!fitting || !unmetNeeds(trip, decision, option).length)),
  )
  const short = decision.needs ? rows.filter(({ option }) => unmetNeeds(trip, decision, option).length).length : 0
  const groups = groupRows(visible, sort, far)
  const addedHere = trip.work.decisions.some(({ id }) => id === decision.id)
  const unused = now.unused.filter((item) => item.decision.id === decision.id)

  useEffect(() => {
    if (focused) document.getElementById(`option-${focused}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focused])

  const phone = useIsMobile()

  const about = (
    <div className="space-y-3">
      {!wide && (
        <>
          <Button size="sm" variant="ghost" className="-ml-2" onClick={onBack}>
            <ArrowLeft aria-hidden /> All decisions
          </Button>
          <div>
            <h2 className="text-base font-semibold">{decision.title}</h2>
            <p className="text-xs text-muted-foreground">{whenOf(trip, decision)}</p>
          </div>
        </>
      )}
      {decision.question && <p className="text-sm">{decision.question}</p>}
      {decision.note && <Note text={decision.note} />}
      {!!decision.links?.length && (
        <div className="text-xs">
          <ExternalLinks links={decision.links} />
        </div>
      )}
      {!!decision.deadlines?.length && (
        <ul className="space-y-0.5 text-xs">
          {decision.deadlines.map(({ date, label }) => (
            <li key={date + label}>
              <span className="font-medium">{shortDate(date)}</span>{' '}
              <span className="text-muted-foreground">{label}</span>
            </li>
          ))}
        </ul>
      )}
      {area && !!wanted.length && (
        <p className="text-xs text-muted-foreground">
          Weighed by {wanted.some((place) => place.wanted) ? 'the' : 'all'} {plural(wanted.length, 'place')}
          {wanted.some((place) => place.wanted) ? ' you want' : ''} in {area}.{' '}
          <button
            type="button"
            className="text-primary underline-offset-2 hover:underline"
            onClick={() => onPlaces(area)}
          >
            Change places
          </button>
        </p>
      )}
      {!decisionApplies(decision, now.chosen, now.party) && (
        <InlineAlert>
          This does not apply to the plan as it is
          {decision.onlyForParty && !decision.onlyForParty.includes(now.party) && `, for ${now.party} travelling`}.
        </InlineAlert>
      )}
      {unused.map(({ option, paid }) => (
        <InlineAlert key={option.id} tone="warning" title="A booking is not in this plan">
          {optionName(option)}
          {paid > 0 && `, ${shown(trip, paid)} paid`}. Choosing another option does not cancel it.
          {option.cancel && ` ${option.cancel}`}
        </InlineAlert>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={status === 'settled' ? 'outline' : 'default'}
          disabled={status === 'open' && !chosen}
          onClick={() => void edit((t) => setStatus(t, decision.id, status === 'settled' ? 'open' : 'settled', YOU))}
        >
          {status === 'settled' ? 'Reopen' : 'Mark settled'}
        </Button>
        {chosen && status === 'open' && (
          <Button size="sm" variant="ghost" onClick={() => void edit((t) => chooseOption(t, decision.id, null, YOU))}>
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
  )
  const order = rows.length > 2 && (
    <StyledSelect
      aria-label="Order of the options"
      value={sort}
      onChange={(event) => setSort(event.target.value as Sort)}
    >
      <option value="file">Suggested order</option>
      <option value="price">Lowest price</option>
      <option value="total">Lowest trip total</option>
      <option value="travel">Least travel</option>
      {far.size > 0 && <option value="near">Closest to your places</option>}
    </StyledSelect>
  )
  const needs = (
    <>
      <NeedsList trip={trip} decision={decision} edit={edit} />
      {short > 0 && (
        <CheckboxField
          label={`Hide ${short} that ${short === 1 ? 'is' : 'are'} not enough`}
          checked={fitting}
          onCheckedChange={setFitting}
        />
      )}
    </>
  )
  const more = (
    <>
      {out > 0 && (
        <Button size="sm" variant="ghost" onClick={() => setShowOut(!showOut)}>
          {showOut ? 'Hide ruled out' : `Show ${out} ruled out`}
        </Button>
      )}
      <NewOption trip={trip} decision={decision} edit={edit} onAdded={onFocus} />
    </>
  )
  const cards = groups.map((group) => (
    <OptionGroup
      key={group[0].option.id}
      trip={trip}
      decision={decision}
      rows={group}
      photos={photos}
      focused={focused}
      onFocus={onFocus}
      far={far}
      onTravel={onTravel}
      edit={edit}
    />
  ))
  const notes = (
    <SidebarSection title="Notes">
      <NoteList trip={trip} about={decision.id} edit={edit} />
    </SidebarSection>
  )

  if (wide && !phone)
    return (
      <div className="grid h-full min-h-0 grid-cols-[17rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">
        <div className="overflow-y-auto border-r">
          <SidebarSection>{about}</SidebarSection>
          {(!!decision.needs?.length || short > 0) && (
            <SidebarSection title="What you need">
              <div className="space-y-3">{needs}</div>
            </SidebarSection>
          )}
          {notes}
        </div>
        <div className="flex min-h-0 flex-col gap-3 p-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">{plural(rows.length, 'option')}</h3>
              <div className="flex flex-wrap items-center gap-4">
                <ShownIn trip={trip} edit={edit} />
                <span className="w-52">{order}</span>
              </div>
            </div>
            <RatesUsed trip={trip} onRates={onRates} />
          </div>
          <CompareTable
            trip={trip}
            decision={decision}
            rows={groups.flat()}
            far={far}
            focused={focused}
            onFocus={onFocus}
            onTravel={onTravel}
            edit={edit}
          />
          <div className="flex max-h-[40%] flex-wrap gap-2 overflow-y-auto">{more}</div>
        </div>
      </div>
    )

  return (
    <>
      <SidebarSection>{about}</SidebarSection>
      <SidebarSection title={plural(rows.length, 'option')} actions={order}>
        <div className="space-y-3">
          {onCompare && rows.length > 2 && (
            <Button size="sm" variant="outline" className="w-full" onClick={onCompare}>
              <Maximize2 aria-hidden /> Compare side by side
            </Button>
          )}
          {wide && (
            <div className="space-y-1.5">
              <ShownIn trip={trip} edit={edit} />
              <RatesUsed trip={trip} onRates={onRates} />
            </div>
          )}
          {needs}
          {cards}
          {more}
        </div>
      </SidebarSection>
      <Considered trip={trip} decision={decision} photos={photos} />
      {notes}
    </>
  )
}

/** A long note keeps to its first lines until asked, so the options are not a page away. */
function Note({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 220
  return (
    <div className="text-xs leading-5 text-muted-foreground">
      <p className={cn('whitespace-pre-line', long && !open && 'line-clamp-3')}>{text}</p>
      {long && (
        <button
          type="button"
          className="text-primary underline-offset-2 hover:underline"
          onClick={() => setOpen(!open)}
        >
          {open ? 'Less' : 'Read all'}
        </button>
      )}
    </div>
  )
}

function OptionGroup({
  trip,
  decision,
  rows,
  photos,
  focused,
  onFocus,
  far,
  onTravel,
  edit,
}: {
  trip: TripOptions
  decision: TripDecision
  rows: OptionPrice[]
  photos: Photos
  focused: string | null
  onFocus: (id: string | null) => void
  far: Map<string, StayReach>
  onTravel: (from: string, to: string) => void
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
              far={far.get(row.option.id)}
              onTravel={onTravel}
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
                  {item.price !== undefined && <Money trip={trip} amount={item.price} />}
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
