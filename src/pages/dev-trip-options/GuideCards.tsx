/** The cards of a guide: chosen by what they say, looked through as a list or on a map, each opened for the rest. */
import { Bike, Bus, Car, Footprints, Plane, Ship, TrainFront, TramFront, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { insetBox } from '@/components/ui/inset-box'
import { Map as BaseMap, MapControls, MapMarker, MarkerContent, MarkerTooltip } from '@/components/ui/map'
import { SearchInput } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { asFound, shown } from '@/lib/tripOptions/currency'
import type { GuideCard, GuidePrice, GuideStep, PartOf, Tone } from '@/lib/tripOptions/guideParts'
import {
  cardFilters,
  cardSource,
  completeCard,
  fitsKinds,
  leastOf,
  workPrice,
  type CardSource,
} from '@/lib/tripOptions/guideView'
import type { LibraryAt } from '@/lib/tripOptions/library'
import type { TripOptions } from '@/lib/tripOptions/model'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { GuideWords } from './GuideWords'
import { KindSelect } from './KindSelect'
import { PhotoStage, PhotoStrip, type Photos } from './PhotoViews'
import { boundsOf } from './mapContent'
import { ExternalLinks, Money, plural } from './shared'

export const TONE: Record<Tone, BadgeTone> = { good: 'success', check: 'warning', bad: 'danger' }
const BY: Record<NonNullable<GuideStep['by']>, LucideIcon> = {
  walk: Footprints,
  train: TrainFront,
  bus: Bus,
  tram: TramFront,
  boat: Ship,
  car: Car,
  bike: Bike,
  plane: Plane,
}
/** So many cards and more can be searched, and so many facts are read before a card is opened. */
const SEARCHED = 12
const FIRST_FACTS = 2
const LONG_TEXT = 170

/** What every part is drawn from. */
export interface GuideShared {
  trip: TripOptions
  photos: Photos
  onAt: (at: LibraryAt) => void
  /** The options of a decision, priced. */
  rowsOf: (decision: string) => OptionPrice[]
  /** The part or card a link opened. */
  item?: string
}

export function GuideMoney({ trip, price, className }: { trip: TripOptions; price: GuidePrice; className?: string }) {
  const { one, all, covers, people } = workPrice(trip, price)
  const found = asFound(trip, price.amount, price)
  return (
    <span className={cn('block text-xs', className)}>
      <span className="text-sm font-semibold tabular-nums">
        {price.basis === 'estimate' && !!price.amount && 'about '}
        {price.amount ? shown(trip, one) : 'Free'}
      </span>
      {!!price.amount && (covers === 1 ? ' each' : covers ? ` for ${covers}` : ' for everyone')}
      <span className="text-muted-foreground">
        {!!price.amount && !!covers && covers !== people && ` · ${shown(trip, all)} for ${people}`}
        {[found, price.note].filter(Boolean).map((words) => ` · ${words}`)}
      </span>
    </span>
  )
}

export function StepList({
  trip,
  steps,
  onAt,
}: {
  trip: TripOptions
  steps: GuideStep[]
  onAt: (at: LibraryAt) => void
}) {
  return (
    <ol className="space-y-2.5">
      {steps.map((step, index) => {
        const Icon = step.by && BY[step.by]
        return (
          <li key={index} className="flex gap-2.5 text-xs">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-medium text-muted-foreground tabular-nums">
              {Icon ? <Icon className="size-3" aria-hidden /> : index + 1}
            </span>
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{step.title}</span>
                {step.price && <GuideMoney trip={trip} price={step.price} />}
              </span>
              {step.text && <GuideWords text={step.text} onOpen={onAt} className="text-muted-foreground" />}
              {step.links && <ExternalLinks links={step.links} />}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function GuideCards({ part, ...shared }: GuideShared & { part: PartOf<'cards'> }) {
  const { trip, item } = shared
  const cards = useMemo(() => part.cards.map((card) => completeCard(trip, card, part.filters)), [trip, part])
  const [kinds, setKinds] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'list' | 'map'>('list')
  const [picked, setPicked] = useState<string | null>(null)
  const filters = cardFilters(cards, part.filters)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const left = cards.filter((card) => {
    if (!fitsKinds(card, kinds)) return false
    const said = [card.title, card.label, card.badge, card.text, card.facts?.flat().join(' ')].join(' ').toLowerCase()
    return words.every((word) => said.includes(word))
  })
  const placed = left.filter(({ at }) => at)
  const mapped = cards.filter(({ at }) => at).length > 1
  const searched = cards.length > SEARCHED
  const card = (one: GuideCard) => <Card key={one.id} {...shared} card={one} open={one.id === item} />
  const chosen = placed.find(({ id }) => id === picked) ?? placed[0]
  return (
    <div className="space-y-3">
      {part.text && <GuideWords text={part.text} onOpen={shared.onAt} className="text-sm leading-6" />}
      {(!!filters.length || searched || mapped) && (
        <div className="flex flex-wrap items-center gap-2">
          {mapped && (
            <SegmentedControl
              label="How to look through them"
              size="sm"
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'List' },
                { value: 'map', label: 'Map' },
              ]}
            />
          )}
          {searched && (
            <span className="min-w-40 flex-1 md:max-w-64">
              <SearchInput
                aria-label={`Search ${part.title ?? 'these'}`}
                placeholder="Search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onClear={() => setQuery('')}
              />
            </span>
          )}
          {filters.map((filter) => (
            <KindSelect
              key={filter.label}
              filter={filter}
              value={kinds[filter.label] ?? ''}
              onChange={(value) => setKinds({ ...kinds, [filter.label]: value })}
            />
          ))}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {left.length < cards.length ? `${left.length} of ${cards.length}` : cards.length}
          </span>
        </div>
      )}
      {!left.length && <p className="text-sm text-muted-foreground">Nothing fits all of these.</p>}
      {view === 'list' ? (
        <div
          className={cn(
            'grid items-start gap-3',
            cards.length > 1 && 'md:grid-cols-2',
            cards.length > 2 && 'xl:grid-cols-3',
          )}
        >
          {left.map(card)}
        </div>
      ) : (
        chosen && (
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <CardsMap cards={placed} picked={chosen.id} onPick={setPicked} />
            {card(chosen)}
          </div>
        )
      )}
    </div>
  )
}

function CardsMap({ cards, picked, onPick }: { cards: GuideCard[]; picked: string; onPick: (id: string) => void }) {
  const [[west, south], [east, north]] = boundsOf(cards.map(({ at }) => at!)) ?? [
    [0, 0],
    [0, 0],
  ]
  return (
    <div className="relative h-80 overflow-hidden rounded-md border lg:h-[28rem]">
      <BaseMap
        center={[(west + east) / 2, (south + north) / 2]}
        zoom={11}
        controls={<MapControls position="top-right" />}
        onMapCreate={(made) => {
          made.once('load', () =>
            made.fitBounds([west, south, east, north], { padding: 50, maxZoom: 15, animate: false }),
          )
        }}
      >
        {/* Picked, one is put on the map anew, and so lies over its neighbours. */}
        {cards.map(({ id, title, at }) => (
          <MapMarker
            key={id === picked ? `${id} picked` : id}
            longitude={at![0]}
            latitude={at![1]}
            onClick={() => onPick(id)}
          >
            <MarkerContent>
              <span
                data-testid="guide-pin"
                className={cn(
                  'block cursor-pointer rounded-full border-2 border-background shadow-md',
                  id === picked ? 'size-5 bg-sky-600' : 'size-4 bg-foreground',
                )}
              />
            </MarkerContent>
            <MarkerTooltip>{title}</MarkerTooltip>
          </MapMarker>
        ))}
      </BaseMap>
    </div>
  )
}

/** What the trip says of it now: its price there, and whether it is in the plan. */
function sourceWords(source: CardSource, rowsOf: GuideShared['rowsOf']) {
  const { decision, option } = source
  if (!decision || !option) return null
  const rows = rowsOf(decision.id)
  const like = rows.filter((row) => row.option.id === option.id || (option.group && row.option.group === option.group))
  return { least: leastOf(rows, option), chosen: like.some((row) => row.chosen) }
}

function Card({ card, open: opened, ...shared }: GuideShared & { card: GuideCard; open: boolean }) {
  const { trip, photos, onAt, rowsOf } = shared
  const [open, setOpen] = useState(opened)
  const source = cardSource(trip, card)
  const live = source && sourceWords(source, rowsOf)
  const { title, label, badge, tone, text, price, steps, links, photos: pictures } = card
  // What is chosen by is a fact too, and may be said over the card already.
  const facts = (card.facts ?? []).filter(([, value]) => value !== badge && !label?.split(' · ').includes(value))
  const long = (text?.length ?? 0) > LONG_TEXT
  const rest = [
    steps && plural(steps.length, 'step'),
    (pictures?.length ?? 0) > 1 && plural(pictures!.length, 'photo'),
    facts.length > FIRST_FACTS &&
      `${facts.length - FIRST_FACTS} more ${facts.length === FIRST_FACTS + 1 ? 'fact' : 'facts'}`,
  ].filter(Boolean)
  return (
    <article
      id={`guide-${card.id}`}
      data-testid="guide-card"
      className={cn(insetBox({ padding: 'none' }), 'overflow-hidden', opened && 'border-primary')}
    >
      {open && (pictures?.length ?? 0) > 1 ? (
        <div className="p-3 pb-0">
          <PhotoStage photos={photos} list={pictures} className="h-48" />
        </div>
      ) : (
        <PhotoStrip photos={photos} list={pictures?.slice(0, 1)} />
      )}
      <div className="space-y-2 p-3">
        <div className="space-y-1">
          {label && <p className="text-xs text-muted-foreground">{label}</p>}
          <h4 className="text-sm font-semibold">{title}</h4>
          <p className="flex flex-wrap gap-1 empty:hidden">
            {badge && <Badge tone={tone ? TONE[tone] : 'neutral'}>{badge}</Badge>}
            {live?.chosen && <Badge tone="info">In the plan</Badge>}
          </p>
        </div>
        {price ? (
          <GuideMoney trip={trip} price={price} />
        ) : (
          live?.least && (
            <p className="text-xs">
              {live.least.more > 0 && 'from '}
              <span className="text-sm font-semibold">
                <Money trip={trip} amount={live.least.own} />
              </span>
              <span className="text-muted-foreground"> for everyone</span>
            </p>
          )
        )}
        {text && (
          <GuideWords
            text={text}
            onOpen={onAt}
            className={cn('text-xs leading-5', long && !open && 'line-clamp-3 [&_p]:inline')}
          />
        )}
        {!!facts.length && (
          <dl className="space-y-1 text-xs">
            {(open ? facts : facts.slice(0, FIRST_FACTS)).map(([name, value]) => (
              <div key={name} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className={cn(!open && 'line-clamp-2')}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {open && steps && <StepList trip={trip} steps={steps} onAt={onAt} />}
        {links && (open || links.length < 3) && (
          <div className="text-xs">
            <ExternalLinks links={links} />
          </div>
        )}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {(!!rest.length || long || (links?.length ?? 0) > 2) && (
            <Button size="xs" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Less' : rest.length ? `Show ${rest.join(', ')}` : 'Read all'}
            </Button>
          )}
          {source && (
            <Button size="xs" variant="outline" onClick={() => onAt(source.at)}>
              {live?.least?.more ? 'See its rates' : 'Open it'}
            </Button>
          )}
        </div>
      </div>
    </article>
  )
}
