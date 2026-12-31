/** One place of the window: what goes for it whichever rate is taken, and its rates, which stay in sight beside it. */
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import type { StayReach } from '@/lib/tripOptions/places'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import { OptionRow } from './OptionParts'
import { PhotoStage, PhotoStrip, type Photos } from './PhotoViews'
import type { PlaceDisplay } from './PlaceDisplay'
import { leadOf, photosOf, sharedFacts, sharedLinks } from './optionGroups'
import { ExternalLinks, plural, type Edit } from './shared'

const RATES_FIRST = 6
/** A fact up to this long sits in a narrow column. Anything longer is read as a sentence. */
const SHORT = 44

function PlaceTitle({ rows }: { rows: OptionPrice[] }) {
  const lead = leadOf(rows).option
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="text-lg font-semibold">{lead.title}</h3>
      {lead.badge && <Badge variant="outline">{lead.badge}</Badge>}
    </div>
  )
}

export function PlaceAbout({
  rows,
  photos,
  pictures,
}: {
  rows: OptionPrice[]
  photos: Photos
  pictures: PlaceDisplay['pictures']
}) {
  const lead = leadOf(rows).option
  const options = rows.map(({ option }) => option)
  const facts = sharedFacts(options)
  const short = facts.filter(([, value]) => value.length <= SHORT)
  const long = facts.filter(([, value]) => value.length > SHORT)
  // The offer itself stays with its rate.
  const links = sharedLinks(options)
  const fact = ([label, value]: [string, string]) => (
    <div key={label}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="leading-5">{value}</dd>
    </div>
  )
  return (
    <article className="space-y-4 p-4" aria-label={lead.title}>
      {pictures === 'large' && <PhotoStage photos={photos} list={photosOf(rows)} className="h-56 md:h-64" />}
      {pictures === 'strip' && <PhotoStrip photos={photos} list={photosOf(rows)} />}
      <header className="space-y-1">
        <PlaceTitle rows={rows} />
        {lead.summary && <p className="text-sm leading-6 text-muted-foreground">{lead.summary}</p>}
      </header>
      {!!short.length && (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-3 text-xs">
          {short.map(fact)}
        </dl>
      )}
      {!!long.length && (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))] gap-x-6 gap-y-3 text-xs">
          {long.map(fact)}
        </dl>
      )}
      {!!links.length && (
        <div className="text-xs">
          <ExternalLinks links={links} />
        </div>
      )}
    </article>
  )
}

export function PlaceRates({
  trip,
  decision,
  rows,
  hidden,
  titled,
  all,
  far,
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
  /** Say which place, where nothing beside it does. */
  titled?: boolean
  /** Every rate at once, where the list has a column of its own. */
  all?: boolean
  far: Map<string, StayReach>
  focused: string | null
  onFocus: (id: string | null) => void
  onTravel: (from: string, to: string) => void
  edit: Edit
}) {
  const [every, setEvery] = useState(false)
  const some =
    all || every || rows.length <= RATES_FIRST + 1
      ? rows
      : rows.filter((row, i) => i < RATES_FIRST || row.chosen || row.option.id === focused)
  return (
    <section className="p-4" aria-label={`Rates of ${leadOf(rows).option.title}`}>
      {titled && <PlaceTitle rows={rows} />}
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
  )
}
