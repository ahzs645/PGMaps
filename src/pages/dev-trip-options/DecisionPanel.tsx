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
import { SegmentedControl } from '@/components/ui/segmented-control'
import { shown } from '@/lib/tripOptions/currency'
import { chooseOption, optionName, removeDecision, setStatus } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { areaOf, staysByReach, wantedPlaces, type StayReach } from '@/lib/tripOptions/places'
import { setBookingNeeded } from '@/lib/tripOptions/receipt'
import { unmetNeeds } from '@/lib/tripOptions/rules'
import {
  decisionApplies,
  decisionStatus,
  findOption,
  findingsOf,
  type OptionPrice,
  type ResolvedTrip,
} from '@/lib/tripOptions/resolve'
import { useIsMobile } from '@/hooks/useIsMobile'
import { standing } from '@/lib/tripOptions/votes'
import { cn } from '@/lib/utils'
import { CompareTable } from './CompareTable'
import { RatesUsed, ShownIn } from './CurrencyControls'
import { whenOf } from './DecisionList'
import { NoteList } from './NoteList'
import { NeedsList } from './NeedsList'
import { NewOption } from './NewOption'
import { OptionRow } from './OptionParts'
import { FindingList } from './FindingList'
import { PhotoStrip, type Photos } from './PhotoViews'
import { PlaceBrowser } from './PlaceBrowser'
import { MixPicker, canMix } from './MixPicker'
import { OptionChart, chartedNeed } from './OptionChart'
import { KindSelect } from './KindSelect'
import { factFilters, groupRows, missesOf, showsPlaces, type Sort } from './optionGroups'
import { ExternalLinks, Money, YOU, plural, type Edit } from './shared'

/**
 * Beside the map as cards, or `wide` in a dialog: places with pictures one at a time, anything else as a table, and as
 * cards again on a phone.
 */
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
  alone,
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
  /** Opened by itself: the head of the page has the way back. */
  alone?: boolean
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
  const [kinds, setKinds] = useState<Record<string, string>>({})
  const [view, setView] = useState<'list' | 'chart' | 'each'>('list')
  const places = showsPlaces(decision)
  // The window has room to choose by kind. A place browser brings its own.
  const filters = useMemo(() => (wide && !places ? factFilters(decision.options) : []), [wide, places, decision])
  const visible = rows.filter(
    ({ option, chosen }) =>
      (chosen ||
        ((showOut || marks?.[option.id] !== 'out') && (!fitting || !unmetNeeds(trip, decision, option).length))) &&
      !missesOf(option, { kinds }).length,
  )
  const short = decision.needs ? rows.filter(({ option }) => unmetNeeds(trip, decision, option).length).length : 0
  const voted = decision.options.some(({ id }) => trip.work.votes?.[`option/${decision.id}/${id}`])
  const groups = groupRows(visible, voted || sort !== 'votes' ? sort : 'file', far, ({ option }) =>
    standing(trip, `option/${decision.id}/${option.id}`),
  )
  const addedHere = trip.work.decisions.some(({ id }) => id === decision.id)
  const unused = now.unused.filter((item) => item.decision.id === decision.id)

  useEffect(() => {
    if (focused) document.getElementById(`option-${focused}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focused])

  const phone = useIsMobile()
  const findings = findingsOf(trip, decision)

  const alerts = (
    <>
      {!decisionApplies(trip, decision, now.chosen, now.party) && (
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
    </>
  )
  const about = (
    <div className="space-y-3">
      {!wide && (
        <>
          {!alone && (
            <Button size="sm" variant="ghost" className="-ml-2" onClick={onBack}>
              <ArrowLeft aria-hidden /> All decisions
            </Button>
          )}
          <div>
            <h2 className="text-base font-semibold">{decision.title}</h2>
            <p className="text-xs text-muted-foreground">{whenOf(trip, decision)}</p>
          </div>
        </>
      )}
      {decision.question && <p className="text-sm">{decision.question}</p>}
      {decision.note && <Note text={decision.note} />}
      {!!findings.length && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="text-xs font-semibold">What we found out</h3>
          <FindingList findings={findings} first={wide ? undefined : 2} />
        </div>
      )}
      {!!decision.links?.length && (
        <div className="text-xs">
          <ExternalLinks links={decision.links} />
        </div>
      )}
      {status !== 'skipped' && !!decision.deadlines?.length && (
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
      {alerts}
      <div className="flex flex-wrap items-center gap-2">
        {status === 'skipped' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void edit((t) => setBookingNeeded(t, decision.id, true, YOU))}
          >
            Restore to booking list
          </Button>
        ) : (
          <Button
            size="sm"
            variant={status === 'settled' ? 'outline' : 'default'}
            disabled={status === 'open' && !chosen}
            onClick={() => void edit((t) => setStatus(t, decision.id, status === 'settled' ? 'open' : 'settled', YOU))}
          >
            {status === 'settled' ? 'Reopen' : 'Mark settled'}
          </Button>
        )}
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
      {voted && <option value="votes">Most votes</option>}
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

  const charted = wide && !places ? chartedNeed(decision) : undefined
  const mixed = wide && !places && canMix(decision, now.party)
  const views = [
    { value: 'list' as const, label: phone ? 'List' : 'Table' },
    ...(charted ? [{ value: 'chart' as const, label: 'Chart' }] : []),
    ...(mixed ? [{ value: 'each' as const, label: 'One for each of you' }] : []),
  ]
  const bar = (views.length > 1 || !!filters.length) && (
    <div className="flex flex-wrap items-center gap-2">
      {views.length > 1 && (
        <SegmentedControl label="How to look at them" size="sm" value={view} onChange={setView} options={views} />
      )}
      {filters.map((filter) => (
        <KindSelect
          key={filter.label}
          filter={filter}
          value={kinds[filter.label] ?? ''}
          onChange={(value) => setKinds({ ...kinds, [filter.label]: value })}
        />
      ))}
      {Object.values(kinds).some(Boolean) && (
        <Button size="xs" variant="ghost" onClick={() => setKinds({})}>
          Clear
        </Button>
      )}
    </div>
  )
  const picked = visible.find(({ option }) => option.id === focused)
  const other =
    view === 'chart' && charted ? (
      <div className="space-y-4">
        <OptionChart {...{ trip, decision, focused, onFocus }} need={charted} rows={visible} />
        {picked && (
          <OptionGroup {...{ trip, decision, photos, focused, onFocus, far, onTravel, edit }} rows={[picked]} />
        )}
      </div>
    ) : view === 'each' && mixed ? (
      <MixPicker
        {...{ trip, decision, edit }}
        rows={visible}
        people={now.party}
        onAdded={(id) => {
          setKinds({})
          setView('list')
          onFocus(id)
        }}
      />
    ) : null
  const counted =
    visible.length < rows.length
      ? `${visible.length} of ${plural(rows.length, 'option')}`
      : plural(rows.length, 'option')

  if (wide && places)
    return (
      <PlaceBrowser
        trip={trip}
        decision={decision}
        rows={visible}
        groups={groups}
        far={far}
        photos={photos}
        focused={focused}
        onFocus={onFocus}
        onTravel={onTravel}
        onRates={onRates}
        edit={edit}
        phone={phone}
        alerts={alerts}
        order={order}
        about={
          <>
            <SidebarSection>{about}</SidebarSection>
            {(!!decision.needs?.length || short > 0) && (
              <SidebarSection title="What you need">
                <div className="space-y-3">{needs}</div>
              </SidebarSection>
            )}
            <SidebarSection title="Another option">{more}</SidebarSection>
            <Considered trip={trip} decision={decision} photos={photos} />
            {notes}
          </>
        }
      />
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
              <h3 className="text-sm font-semibold">{counted}</h3>
              <div className="flex flex-wrap items-center gap-4">
                <ShownIn trip={trip} edit={edit} />
                <span className="w-52">{order}</span>
              </div>
            </div>
            <RatesUsed trip={trip} onRates={onRates} />
          </div>
          {bar}
          {other ? (
            <div className="min-h-0 flex-1 overflow-y-auto">{other}</div>
          ) : (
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
          )}
          <div className="flex max-h-[40%] flex-wrap gap-2 overflow-y-auto">{more}</div>
        </div>
      </div>
    )

  return (
    <>
      <SidebarSection>{about}</SidebarSection>
      <SidebarSection title={counted} actions={order}>
        <div className="space-y-3">
          {onCompare && rows.length > 2 && (
            <Button size="sm" variant="outline" className="w-full" onClick={onCompare}>
              <Maximize2 aria-hidden /> {places ? 'Look through them in a window' : 'Compare side by side'}
            </Button>
          )}
          {wide && (
            <div className="space-y-1.5">
              <ShownIn trip={trip} edit={edit} />
              <RatesUsed trip={trip} onRates={onRates} />
            </div>
          )}
          {bar}
          {needs}
          {other ?? cards}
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
        {option.ifYouHave && <p className="text-xs font-medium">Only if you have {option.ifYouHave}</p>}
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
