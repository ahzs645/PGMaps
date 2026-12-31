/**
 * Places with pictures looked through in a window: every one in a list, the open one in full with all of its rates, all
 * of them on a map, and every rate as a table. What it can filter by comes from the facts the options have.
 */
import { ArrowLeft } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { localDayOf } from '@/lib/localDay'
import { shown } from '@/lib/tripOptions/currency'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { bookingOf } from '@/lib/tripOptions/party'
import type { StayReach } from '@/lib/tripOptions/places'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { CompareTable } from './CompareTable'
import { RatesUsed, ShownIn } from './CurrencyControls'
import { OptionRow } from './OptionParts'
import { OptionsMap } from './OptionsMap'
import { PhotoStage, Thumb, type Photos } from './PhotoViews'
import { boundsOf, optionPins } from './mapContent'
import { factFilters, factOf, groupOf, sharedFacts, type FactFilter } from './optionGroups'
import { ExternalLinks, plural, type Edit } from './shared'

const VIEWS = [
  { value: 'places', label: 'Places' },
  { value: 'map', label: 'Map' },
  { value: 'rates', label: 'All rates' },
  { value: 'about', label: 'Found out' },
] as const
type View = (typeof VIEWS)[number]['value']
const RATES_FIRST = 6

export function PlaceBrowser({
  trip,
  decision,
  rows,
  groups,
  far,
  photos,
  focused,
  onFocus,
  onTravel,
  onRates,
  edit,
  phone,
  alerts,
  order,
  about,
}: {
  trip: TripOptions
  decision: TripDecision
  /** Every rate still in the running, and the same by place in the order asked for. */
  rows: OptionPrice[]
  groups: OptionPrice[][]
  far: Map<string, StayReach>
  photos: Photos
  focused: string | null
  onFocus: (id: string | null) => void
  onTravel: (from: string, to: string) => void
  onRates: () => void
  edit: Edit
  phone: boolean
  alerts: ReactNode
  order: ReactNode
  /** The decision itself: its question, what was found out, its notes. */
  about: ReactNode
}) {
  const [view, setView] = useState<View>('places')
  const [picked, setPicked] = useState<string | null>(null)
  const [kinds, setKinds] = useState<Record<string, string>>({})
  const [free, setFree] = useState(false)
  const filters = useMemo(() => factFilters(decision.options), [decision])
  const today = localDayOf(new Date())
  const stillFree = ({ option }: OptionPrice) => !!option.freeUntil && option.freeUntil >= today
  const fits = (row: OptionPrice) =>
    (!free || stillFree(row)) &&
    filters.every(({ label }) => !kinds[label] || factOf(row.option, label) === kinds[label])
  const left = groups.map((group) => group.filter(fits)).filter((group) => group.length)
  const all = left.flat()

  // The option picked on a map or in the table opens its place; else the one picked here, the chosen, the first.
  const keyOf = (group: OptionPrice[]) => groupOf(group[0].option)
  const place = left.find((group) => keyOf(group) === picked)
  const open = place ?? left.find((group) => group.some(({ chosen }) => chosen)) ?? left[0]
  const listed = !phone || !place

  const { load } = photos
  const first = useMemo(() => groups.flatMap((group) => group[0].option.photos?.[0]?.src ?? []), [groups])
  const wanted = first.join('\n')
  useEffect(() => {
    if (wanted) load(wanted.split('\n'))
  }, [wanted, load])

  // On a phone the list and the open place share one scroll: a place opens at its top, and back returns to its row.
  const root = useRef<HTMLDivElement>(null)
  const last = useRef<string | null>(null)
  useEffect(() => {
    if (!phone) return
    if (picked) root.current?.scrollIntoView({ block: 'start' })
    else if (last.current)
      root.current?.querySelector(`[data-place="${CSS.escape(last.current)}"]`)?.scrollIntoView({ block: 'center' })
    last.current = picked
  }, [phone, picked])

  const pick = (key: string | null) => {
    setPicked(key)
    onFocus(null)
  }
  const openOption = (id: string) => {
    const row = rows.find(({ option }) => option.id === id)
    if (!row) return
    setPicked(groupOf(row.option))
    onFocus(id)
    setView('places')
  }
  const filtered = free || Object.values(kinds).some(Boolean)

  const bar = (
    <div className="shrink-0 space-y-3 border-b p-3 workspace-sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SegmentedControl
          label="How to look at them"
          size="sm"
          fullWidth={phone}
          className={phone ? 'w-full' : undefined}
          value={view}
          options={VIEWS.filter(({ value }) => !phone || value !== 'rates')}
          onChange={setView}
        />
        <div className="space-y-1">
          <ShownIn trip={trip} edit={edit} />
          {!phone && <RatesUsed trip={trip} onRates={onRates} />}
        </div>
      </div>
      {alerts}
      {view !== 'about' && listed && (
        <div className="flex flex-wrap items-center gap-2">
          {filters.map((filter) => (
            <KindSelect
              key={filter.label}
              filter={filter}
              value={kinds[filter.label] ?? ''}
              onChange={(value) => setKinds({ ...kinds, [filter.label]: value })}
            />
          ))}
          <span className="min-w-36 flex-1 workspace-sm:max-w-52">{order}</span>
          {rows.some(stillFree) && <CheckboxField label="Free to cancel" checked={free} onCheckedChange={setFree} />}
          <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
            {plural(left.length, 'place')}, {plural(all.length, 'rate')}
          </span>
        </div>
      )}
    </div>
  )

  const list = (
    <ul className="divide-y">
      {left.map((group) => {
        const lead = group.find(({ chosen }) => chosen) ?? group[0]
        const { option } = lead
        const low = Math.min(...group.map(({ own }) => own))
        const kindsHere = filters.flatMap(({ label }) => {
          const values = new Set(group.map((row) => factOf(row.option, label)))
          return values.size === 1 ? [...values].flatMap((value) => value ?? []) : []
        })
        return (
          <li key={keyOf(group)}>
            <button
              type="button"
              data-testid="place-row"
              data-place={keyOf(group)}
              aria-current={!phone && group === open}
              className={cn(
                'flex w-full gap-3 p-3 text-left hover:bg-muted',
                !phone && group === open && 'bg-muted ring-2 ring-primary ring-inset',
              )}
              onClick={() => pick(keyOf(group))}
            >
              <Thumb photos={photos} photo={option.photos?.[0]} />
              <span className="min-w-0 flex-1 text-xs">
                <span className="block text-sm font-semibold">{option.title}</span>
                <span className="block">
                  <span className="font-semibold tabular-nums">
                    {group.length > 1 && 'from '}
                    {shown(trip, low)}
                  </span>
                  {group.length > 1 && <span className="text-muted-foreground"> · {plural(group.length, 'rate')}</span>}
                </span>
                <span className="block text-muted-foreground">{kindsHere.slice(0, 3).join(' · ')}</span>
                <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
                  {group.some((row) => bookingOf(trip, decision.id, row.option)) && (
                    <Badge tone="success">Booked</Badge>
                  )}
                  {group.some(({ chosen }) => chosen) && <Badge tone="info">In the plan</Badge>}
                  {option.badge && <Badge variant="outline">{option.badge}</Badge>}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
  const none = (
    <div className="space-y-2 p-4 text-sm">
      <p>Nothing fits all of these.</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setKinds({})
          setFree(false)
        }}
      >
        Show everything
      </Button>
    </div>
  )
  const detail = open && (
    <PlaceDetail
      key={keyOf(open)}
      {...{ trip, decision, far, photos, focused, onFocus, onTravel, edit }}
      rows={open}
      hidden={(groups.find((group) => keyOf(group) === keyOf(open))?.length ?? open.length) - open.length}
    />
  )

  return (
    <div ref={root} className={cn('flex h-full min-h-0 flex-col', phone && 'min-h-full')}>
      {bar}
      {view === 'about' && <div className="mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto">{about}</div>}
      {view === 'rates' && (
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <CompareTable {...{ trip, decision, far, focused, onFocus, onTravel, edit }} rows={all} />
        </div>
      )}
      {(view === 'places' || view === 'map') && !left.length && none}
      {view === 'map' && !!left.length && (
        <PlacesMap trip={trip} decision={decision} rows={all} onOption={openOption} />
      )}
      {view === 'places' &&
        !!left.length &&
        (phone ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {place ? (
              <>
                <Button size="sm" variant="ghost" className="mt-2 ml-1" onClick={() => pick(null)}>
                  <ArrowLeft aria-hidden /> {filtered ? 'Back to the list' : `All ${groups.length} places`}
                </Button>
                {detail}
              </>
            ) : (
              list
            )}
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[21rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">
            <div className="overflow-y-auto border-r">{list}</div>
            <div className="overflow-y-auto">{detail}</div>
          </div>
        ))}
    </div>
  )
}

function KindSelect({
  filter: { label, values },
  value,
  onChange,
}: {
  filter: FactFilter
  value: string
  onChange: (value: string) => void
}) {
  return (
    <span className="min-w-36 flex-1 workspace-sm:max-w-52">
      <StyledSelect aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{`${label}: any`}</option>
        {values.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </StyledSelect>
    </span>
  )
}

/** One place in full: what goes for all of its rates once, then each rate. */
function PlaceDetail({
  trip,
  decision,
  rows,
  hidden,
  far,
  photos,
  focused,
  onFocus,
  onTravel,
  edit,
}: {
  trip: TripOptions
  decision: TripDecision
  rows: OptionPrice[]
  /** Rates of it the filters leave out. */
  hidden: number
  far: Map<string, StayReach>
  photos: Photos
  focused: string | null
  onFocus: (id: string | null) => void
  onTravel: (from: string, to: string) => void
  edit: Edit
}) {
  const [every, setEvery] = useState(false)
  const lead = (rows.find(({ chosen }) => chosen) ?? rows[0]).option
  const facts = sharedFacts(rows.map(({ option }) => option))
  // Links every rate has are of the place. The offer itself stays with its rate.
  const links = (lead.links ?? []).filter(({ url }) =>
    rows.every(({ option }) => option.links?.some((link) => link.url === url)),
  )
  const some =
    every || rows.length <= RATES_FIRST + 1
      ? rows
      : rows.filter((row, i) => i < RATES_FIRST || row.chosen || row.option.id === focused)
  return (
    <article className="space-y-4 p-4" aria-label={lead.title}>
      <PhotoStage photos={photos} list={lead.photos} />
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold">{lead.title}</h3>
          {lead.badge && <Badge variant="outline">{lead.badge}</Badge>}
        </div>
        {lead.summary && <p className="text-sm leading-6 text-muted-foreground">{lead.summary}</p>}
      </header>
      {!!facts.length && (
        <dl className="grid gap-x-6 gap-y-3 text-xs workspace-sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label} className={cn(value.length > 160 && 'workspace-sm:col-span-2')}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="leading-5">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!links.length && (
        <div className="text-xs">
          <ExternalLinks links={links} />
        </div>
      )}
      <section>
        <h4 className="border-b pb-2 text-sm font-semibold">{plural(rows.length, 'rate')}</h4>
        <ul className="divide-y">
          {some.map((row) => (
            <OptionRow
              key={row.option.id}
              {...{ trip, decision, row, onFocus, onTravel, edit }}
              focused={focused === row.option.id}
              far={far.get(row.option.id)}
            />
          ))}
        </ul>
        {some.length < rows.length && (
          <Button size="sm" variant="ghost" onClick={() => setEvery(true)}>
            Show {rows.length - some.length} more rates
          </Button>
        )}
        {hidden > 0 && (
          <p className="pt-2 text-xs text-muted-foreground">{plural(hidden, 'more rate')} without the filters.</p>
        )}
      </section>
    </article>
  )
}

function PlacesMap({
  trip,
  decision,
  rows,
  onOption,
}: {
  trip: TripOptions
  decision: TripDecision
  rows: OptionPrice[]
  onOption: (id: string) => void
}) {
  const pins = useMemo(() => optionPins(trip, decision, rows), [trip, decision, rows])
  const bounds = boundsOf(pins.map(({ at }) => at))
  const [[west, south], [east, north]] = bounds ?? [
    [0, 0],
    [0, 0],
  ]
  return (
    <div className="relative min-h-80 flex-1">
      <BaseMap
        center={[(west + east) / 2, (south + north) / 2]}
        zoom={11}
        controls={<MapControls position="top-right" />}
        onMapCreate={(map) => {
          map.once('load', () =>
            map.fitBounds([west, south, east, north], { padding: 70, maxZoom: 15, animate: false }),
          )
        }}
      >
        <OptionsMap
          lines={[]}
          faint={false}
          places={[]}
          spots={[]}
          options={pins}
          focused={null}
          onOption={onOption}
          onDay={() => undefined}
          onWay={() => undefined}
          onSpot={() => undefined}
        />
      </BaseMap>
    </div>
  )
}
