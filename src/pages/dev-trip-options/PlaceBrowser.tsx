/**
 * Places with pictures looked through in a window: every one in a list, the open one or a map of them all in the middle,
 * and its rates beside that. Every rate is also a table. What it can filter by comes from the facts the options have.
 */
import { ArrowLeft } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { Map as BaseMap, MapControls, type MapRef } from '@/components/ui/map'
import { ResizableSplit, type ResizablePane } from '@/components/ui/resizable-split'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useElementSize } from '@/hooks/useElementSize'
import { localDayOf } from '@/lib/localDay'
import { shown } from '@/lib/tripOptions/currency'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { bookingOf } from '@/lib/tripOptions/party'
import type { StayReach } from '@/lib/tripOptions/places'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { CompareTable } from './CompareTable'
import { KindSelect } from './KindSelect'
import { OptionsMap } from './OptionsMap'
import { Thumb, type Photos } from './PhotoViews'
import { PlaceAbout, PlaceRates } from './PlaceDetail'
import { DisplayMenu, usePlaceDisplay } from './PlaceDisplay'
import { boundsOf, optionPins } from './mapContent'
import { factFilters, groupOf, leadOf, leftOut, missesOf, photosOf, sharedFacts, type Wanted } from './optionGroups'
import { plural, type Edit } from './shared'

const VIEWS = [
  { value: 'places', label: 'Places' },
  { value: 'map', label: 'Map' },
  { value: 'rates', label: 'All rates' },
  { value: 'about', label: 'Found out' },
] as const
type View = (typeof VIEWS)[number]['value']
/** From this width of the window the rates have a column of their own. */
const BESIDE = 940
/** A split inside a window goes by the window, which is never this narrow off a phone. */
const ALWAYS = '(min-width: 0px)'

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
  const [picked, setPicked] = useState<string | null>(() => {
    const at = decision.options.find(({ id }) => id === focused)
    return at ? groupOf(at) : null
  })
  /** A place opened although the filters leave it out, until they change. */
  const [peeked, setPeeked] = useState<string | null>(null)
  const [kinds, setKinds] = useState<Record<string, string>>({})
  const [free, setFree] = useState(false)
  const [display, setDisplay] = usePlaceDisplay()
  const filters = useMemo(() => factFilters(decision.options), [decision])
  const today = localDayOf(new Date())
  const wanted: Wanted = { kinds, freeOn: free ? today : undefined }
  const fits = ({ option }: OptionPrice) => !missesOf(option, wanted).length
  const left = groups.map((group) => group.filter(fits)).filter((group) => group.length)
  const out = leftOut(groups, wanted)
  const all = left.flat()

  // The option picked on a map or in the table opens its place; else the one picked here, the chosen, the first.
  const keyOf = (group: OptionPrice[]) => groupOf(group[0].option)
  const place =
    out.find(({ rows: group }) => keyOf(group) === peeked)?.rows ?? left.find((group) => keyOf(group) === picked)
  const open = place ?? left.find((group) => group.some(({ chosen }) => chosen)) ?? left[0]
  const listed = !phone || !place

  const { load } = photos
  const first = useMemo(() => groups.flatMap((group) => photosOf(group)?.[0]?.src ?? []), [groups])
  const paths = first.join('\n')
  useEffect(() => {
    if (paths) load(paths.split('\n'))
  }, [paths, load])

  // On a phone the list and the open place share one scroll: a place opens at its top, and back returns to its row.
  const root = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(root)
  // Places with one rate each would leave that column nearly empty.
  const beside = width >= BESIDE && groups.some((group) => group.length > 1)
  const last = useRef<string | null>(null)
  const shownKey = place ? keyOf(place) : null
  useEffect(() => {
    if (!phone) return
    if (shownKey) root.current?.scrollIntoView({ block: 'start' })
    else if (last.current)
      root.current?.querySelector(`[data-place="${CSS.escape(last.current)}"]`)?.scrollIntoView({ block: 'center' })
    last.current = shownKey
  }, [phone, shownKey])

  const pick = (key: string | null) => {
    setPicked(key)
    setPeeked(null)
    onFocus(null)
  }
  const peek = (key: string) => {
    setPeeked(key)
    onFocus(null)
  }
  const refilter = (next: { kinds?: Record<string, string>; free?: boolean }) => {
    if (next.kinds) setKinds(next.kinds)
    if (next.free !== undefined) setFree(next.free)
    setPeeked(null)
  }
  const openOption = (id: string) => {
    const row = rows.find(({ option }) => option.id === id)
    if (!row) return
    pick(groupOf(row.option))
    // On the map with the rates beside it, the place opens there. Anywhere else it opens in full.
    if (view === 'map' && beside) return
    onFocus(id)
    setView('places')
  }
  const filtered = free || Object.values(kinds).some(Boolean)
  const count = (
    <span className="text-xs text-muted-foreground" aria-live="polite">
      {filtered ? `${left.length} of ${plural(groups.length, 'place')}` : plural(left.length, 'place')}
      {view === 'rates' && `, ${plural(all.length, 'rate')}`}
    </span>
  )
  const everything = filtered && (
    <Button size="xs" variant="ghost" onClick={() => refilter({ kinds: {}, free: false })}>
      Show everything
    </Button>
  )

  const bar = (
    <div className="shrink-0 space-y-2 border-b px-3 pb-3 md:px-4">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="How to look at them"
          size="sm"
          fullWidth={phone}
          className={phone ? 'w-full' : undefined}
          value={view}
          options={VIEWS.filter(({ value }) => !phone || value !== 'rates')}
          onChange={setView}
        />
        {view !== 'about' && listed && (
          <>
            {filters.map((filter) => (
              <KindSelect
                key={filter.label}
                filter={filter}
                value={kinds[filter.label] ?? ''}
                onChange={(value) => refilter({ kinds: { ...kinds, [filter.label]: value } })}
              />
            ))}
            {rows.some(({ option }) => option.freeUntil && option.freeUntil >= today) && (
              <CheckboxField label="Free to cancel" checked={free} onCheckedChange={(on) => refilter({ free: on })} />
            )}
          </>
        )}
        <span className="ml-auto">
          <DisplayMenu {...{ trip, display, onRates, edit }} onDisplay={setDisplay} />
        </span>
      </div>
      {alerts}
    </div>
  )

  const row = (group: OptionPrice[], why?: string[]) => {
    const { option } = leadOf(group)
    const key = keyOf(group)
    const here = !phone && group === open
    const low = Math.min(...group.map(({ own }) => own))
    const shared = new Map(sharedFacts(group.map((rate) => rate.option)))
    // A filter in use says the same of every place left, so it is not said on each.
    const words = why ?? filters.flatMap(({ label }) => (kinds[label] ? [] : (shared.get(label) ?? [])))
    const photo = photosOf(group)?.[0]
    const small = display.list === 'compact' || !!why
    return (
      <li key={key}>
        <button
          type="button"
          data-testid={why ? 'place-left-out' : 'place-row'}
          data-place={key}
          aria-current={here}
          className={cn(
            'flex w-full gap-3 px-3 text-left hover:bg-muted',
            small ? 'py-2' : 'py-3',
            here && 'bg-muted ring-2 ring-primary ring-inset',
          )}
          onClick={() => (why ? peek(key) : pick(key))}
        >
          {!small && photo && <Thumb photos={photos} photo={photo} className="size-16" />}
          <span className="min-w-0 flex-1 text-xs">
            <span className={cn(small && 'flex items-baseline justify-between gap-2')}>
              <span className={cn('block text-sm', why ? 'font-medium' : 'font-semibold')}>{option.title}</span>
              <span className="block whitespace-nowrap">
                <span className="font-semibold tabular-nums">
                  {group.length > 1 && !small && 'from '}
                  {shown(trip, low)}
                </span>
                {group.length > 1 && !small && (
                  <span className="text-muted-foreground"> · {plural(group.length, 'rate')}</span>
                )}
              </span>
            </span>
            <span className="block text-muted-foreground">{words.join(' · ')}</span>
            <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
              {group.some((rate) => bookingOf(trip, decision.id, rate.option)) && <Badge tone="success">Booked</Badge>}
              {group.some(({ chosen }) => chosen) && <Badge tone="info">In the plan</Badge>}
              {!small && option.badge && <Badge variant="outline">{option.badge}</Badge>}
            </span>
          </span>
        </button>
      </li>
    )
  }
  const list = (
    <>
      <div className="flex items-center gap-2 border-b px-3 py-1">
        <span className="shrink-0">{count}</span>
        <span className="ml-auto min-w-0 max-w-44 flex-1">{order}</span>
      </div>
      {left.length ? (
        <ul className="divide-y">{left.map((group) => row(group))}</ul>
      ) : (
        <p className="p-3 text-sm">Nothing fits all of these.</p>
      )}
      {!out.length && everything}
      {!!out.length && (
        <section aria-label="Left out by the filters">
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-y bg-muted/50 py-1 pr-1 pl-3">
            <h3 className="text-xs font-medium">Left out, and why</h3>
            {everything}
          </div>
          <ul className="divide-y">{out.map(({ rows: group, why }) => row(group, why))}</ul>
        </section>
      )}
    </>
  )

  // The two are siblings when stacked, so their keys differ: with the same one, React leaves the last place behind.
  const overview = open && (
    <PlaceAbout key={`about ${keyOf(open)}`} rows={open} photos={photos} pictures={display.pictures} />
  )
  const rates = open && (
    <PlaceRates
      key={`rates ${keyOf(open)}`}
      {...{ trip, decision, far, focused, onFocus, onTravel, edit }}
      rows={open}
      hidden={(groups.find((group) => keyOf(group) === keyOf(open))?.length ?? open.length) - open.length}
      titled={view === 'map'}
      all={beside}
    />
  )
  // A place opened from the left out ones has its pin too.
  const pinned = open && !left.includes(open) ? [...all, ...open] : all
  const map = <PlacesMap trip={trip} decision={decision} rows={pinned} open={open} onOption={openOption} />
  const scroll = (content: ReactNode) => <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>
  const middle =
    view === 'map'
      ? map
      : beside
        ? scroll(overview)
        : scroll(
            <>
              {overview}
              {rates}
            </>,
          )
  const panes: ResizablePane[] = [
    { id: 'places', label: 'places', size: 27, min: 210, content: scroll(list) },
    { id: 'place', label: 'the open place', size: 43, min: 280, content: middle },
    ...(beside ? [{ id: 'rates', label: 'its rates', size: 30, min: 250, content: scroll(rates) }] : []),
  ]

  return (
    <div ref={root} className={cn('flex h-full min-h-0 flex-col', phone && 'min-h-full')}>
      {bar}
      {view === 'about' && <div className="mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto">{about}</div>}
      {view === 'rates' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pt-2 pb-4">
          <div className="flex items-center gap-2">
            {count}
            {everything}
            <span className="ml-auto w-44">{order}</span>
          </div>
          <CompareTable {...{ trip, decision, far, focused, onFocus, onTravel, edit }} rows={all} />
        </div>
      )}
      {phone && view === 'map' && map}
      {phone &&
        view === 'places' &&
        scroll(
          place ? (
            <>
              <Button size="sm" variant="ghost" className="mt-2 ml-1" onClick={() => pick(null)}>
                <ArrowLeft aria-hidden /> {filtered ? 'Back to the list' : `All ${groups.length} places`}
              </Button>
              {overview}
              {rates}
            </>
          ) : (
            list
          ),
        )}
      {!phone && (view === 'places' || view === 'map') && !!width && (
        <ResizableSplit
          direction="row"
          splitQuery={ALWAYS}
          storageKey={`pgmaps-trip-options-places-${panes.length}`}
          className="flex-1"
          panes={panes}
        />
      )}
    </div>
  )
}

function PlacesMap({
  trip,
  decision,
  rows,
  open,
  onOption,
}: {
  trip: TripOptions
  decision: TripDecision
  rows: OptionPrice[]
  /** The place in the list that is open, marked here and brought into view. */
  open?: OptionPrice[]
  onOption: (id: string) => void
}) {
  const [map, setMap] = useState<MapRef | null>(null)
  const pins = useMemo(() => optionPins(trip, decision, rows), [trip, decision, rows])
  const focused = pins.find(({ id }) => open?.some(({ option }) => option.id === id))
  const spot = focused?.at.join()
  useEffect(() => {
    if (!map || !spot) return
    const [lng, lat] = spot.split(',').map(Number)
    if (map.loaded() && !map.getBounds().contains([lng, lat])) map.easeTo({ center: [lng, lat] })
  }, [map, spot])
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
        onMapCreate={(made) => {
          setMap(made)
          made.once('load', () =>
            made.fitBounds([west, south, east, north], { padding: 70, maxZoom: 15, animate: false }),
          )
        }}
      >
        <OptionsMap
          lines={[]}
          faint={false}
          places={[]}
          spots={[]}
          options={pins}
          focused={focused?.id ?? null}
          onOption={onOption}
          onPlace={() => undefined}
          onLine={() => undefined}
          onSpot={() => undefined}
        />
      </BaseMap>
    </div>
  )
}
