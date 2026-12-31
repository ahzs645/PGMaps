/**
 * Everything there is to read about the trip in one window, decided or not: guide pages, comparisons, every decision
 * with all of its options, what was found out, things to do and other trips. The list can be searched; one opens in its
 * place, with the way back above it.
 */
import { ArrowLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { SearchInput } from '@/components/ui/map-panels'
import {
  excerptOf,
  libraryPath,
  searchLibrary,
  tripFindings,
  tripGuides,
  tripLibrary,
  type LibraryAt,
  type LibraryEntry,
  type LibraryKind,
} from '@/lib/tripOptions/library'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { compareOptions, tripDecisions, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { scrollParent } from '@/lib/scrollParent'
import { cn } from '@/lib/utils'
import { ComparisonWindow } from './ComparisonWindow'
import { whenOf } from './DecisionList'
import { DecisionPanel } from './DecisionPanel'
import { FindingList } from './FindingList'
import { GuideView, NewGuide } from './GuideView'
import type { Mark } from './marks'
import type { Photos } from './PhotoViews'
import { WholeTrips } from './PlansPanel'
import type { Edit } from './shared'
import { ThingsWindow } from './ThingsWindow'
import { StatusBadge, type TripStatus } from './TripRow'

const NAME = 'Guides and options'
const GUIDES = 'Guides'
const PARTS: { title: string; kinds: LibraryKind[] }[] = [
  { title: GUIDES, kinds: ['guide'] },
  { title: 'Pros, cons and ratings', kinds: ['compare'] },
  { title: 'Decisions and their options', kinds: ['decision'] },
  { title: 'More about the trip', kinds: ['findings', 'things', 'trips'] },
]
const STATUS: Record<NonNullable<LibraryEntry['status']>, { status: TripStatus; words: string }> = {
  open: { status: 'choose', words: 'To decide' },
  chosen: { status: 'chosen', words: 'Chosen' },
  settled: { status: 'settled', words: 'Settled' },
  skipped: { status: 'skipped', words: 'No booking needed' },
}
/** Lines of one entry shown for a search before "and 12 more". */
const LINES = 4

interface Elsewhere {
  /** Leave the window for another part of the page. */
  onDay: (day: number) => void
  onMap: (mark: Mark) => void
  onTravel: (from: string, to: string) => void
  onPlaces: (area: string) => void
  onRates: () => void
}
interface Shared extends Elsewhere {
  trip: TripOptions
  now: ResolvedTrip
  photos: Photos
  edit: Edit
  phone: boolean
}

export function LibraryWindow({
  at,
  onAt,
  onClose,
  frame,
  ...shared
}: Shared & {
  /** What is open, or null for the list of everything. */
  at: LibraryAt | null
  onAt: (at: LibraryAt | 'index') => void
  onClose: () => void
  /** The size the large windows of the page share. */
  frame: Partial<ComponentProps<typeof PanelDialog>>
}) {
  const { trip, now } = shared
  const entries = useMemo(() => tripLibrary(trip, now), [trip, now])
  const [query, setQuery] = useState('')
  // Coming back from one finds the list at its row.
  const last = useRef<string | null>(null)
  const open = at && entries.find((entry) => entry.at.kind === at.kind && (!entry.at.id || entry.at.id === at.id))
  const path = open ? libraryPath(open.at) : null
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Only what scrolls is moved: `scrollIntoView` would push the title out of the window with it.
    const row = path
      ? root.current
      : last.current && root.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(last.current)}"]`)
    const list = row ? scrollParent(row) : null
    if (row && list)
      list.scrollTop = path
        ? 0
        : list.scrollTop + row.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 2
    last.current = path
  }, [path])
  return (
    <PanelDialog
      title={open ? open.title : NAME}
      subtitle={open ? undefined : 'All there is to read and compare, decided or not. Looking changes nothing.'}
      {...frame}
      onClose={onClose}
    >
      {/* On a phone the window scrolls as a whole, under the way back. */}
      <div ref={root} className="sm:flex sm:h-full sm:min-h-0 sm:flex-col">
        {open ? (
          <>
            <div
              className={cn(
                'sticky top-0 z-20 shrink-0 bg-background px-3 py-1.5',
                // The options have a row of choices of their own right under it.
                open.at.kind !== 'decision' && 'border-b',
              )}
            >
              <Button size="sm" variant="ghost" onClick={() => onAt('index')}>
                <ArrowLeft aria-hidden /> All guides and options
              </Button>
            </div>
            <div className="sm:min-h-0 sm:flex-1 sm:overflow-y-auto [&>*]:scroll-mt-12">
              <OpenEntry key={path} {...shared} at={{ ...at, ...open.at }} onAt={onAt} />
            </div>
          </>
        ) : (
          <div className="sm:min-h-0 sm:flex-1 sm:overflow-y-auto">
            <Everything {...{ trip, entries, query, onAt }} edit={shared.edit} onQuery={setQuery} />
          </div>
        )}
      </div>
    </PanelDialog>
  )
}

function Everything({
  trip,
  entries,
  query,
  edit,
  onQuery,
  onAt,
}: {
  trip: TripOptions
  entries: LibraryEntry[]
  query: string
  edit: Edit
  onQuery: (query: string) => void
  onAt: (at: LibraryAt) => void
}) {
  const [writing, setWriting] = useState(false)
  const [about, setAbout] = useState('')
  const found = useMemo(() => searchLibrary(entries, query), [entries, query])
  const decisions = useMemo(() => new Map(tripDecisions(trip).map((item) => [item.id, item])), [trip])
  return (
    <>
      <div className="sticky top-0 z-10 border-b bg-background p-3 md:px-4">
        <SearchInput
          icon
          aria-label="Search guides and options"
          placeholder="Search every guide, option and finding"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onClear={() => onQuery('')}
        />
      </div>
      <div className="space-y-6 p-3 md:p-4">
        {PARTS.map(({ title, kinds }) => {
          const list = found.filter((entry) => kinds.includes(entry.at.kind))
          const guides = title === GUIDES && !query.trim()
          return (
            (guides || !!list.length) && (
              <section key={title} aria-label={title} className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">
                    {title} <span className="font-normal text-muted-foreground tabular-nums">{list.length}</span>
                  </h3>
                  {guides && (
                    <Button size="xs" variant="outline" aria-expanded={writing} onClick={() => setWriting(!writing)}>
                      <Plus aria-hidden /> New guide
                    </Button>
                  )}
                </div>
                {guides && writing && (
                  <div className={cn(insetBox({ padding: 'none' }), 'max-w-xl space-y-3 p-3')}>
                    <p className="text-xs text-muted-foreground">
                      Give the brief to any agent. It answers with parts this page knows how to draw, such as cards,
                      tables and charts, and you add the answer here.
                    </p>
                    <FormField label="What it is about">
                      <input
                        className={FORM_INPUT_CLASS}
                        value={about}
                        maxLength={300}
                        placeholder="Rainy days, lockers, eating late…"
                        onChange={(event) => setAbout(event.target.value)}
                      />
                    </FormField>
                    <NewGuide {...{ trip, about, edit }} onAdded={(id) => onAt({ kind: 'guide', id })} />
                  </div>
                )}
                <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {list.map((entry) => (
                    <EntryCard
                      key={libraryPath(entry.at)}
                      {...{ trip, entry, query, onAt }}
                      decision={entry.at.kind === 'decision' ? decisions.get(entry.at.id ?? '') : undefined}
                    />
                  ))}
                </ul>
              </section>
            )
          )
        })}
        {!found.length && <p className="text-sm text-muted-foreground">Nothing here says “{query.trim()}”.</p>}
      </div>
    </>
  )
}

function EntryCard({
  trip,
  entry,
  decision,
  query,
  onAt,
}: {
  trip: TripOptions
  entry: LibraryEntry
  decision?: TripDecision
  query: string
  onAt: (at: LibraryAt) => void
}) {
  const { at, title, detail, holds, status } = entry
  const lines = query.trim() ? entry.lines : []
  const badge = status && STATUS[status]
  const small = [decision && whenOf(trip, decision), holds].filter(Boolean).join(' · ')
  return (
    <li data-entry={libraryPath(at)} className={cn(insetBox({ padding: 'none' }), 'flex flex-col overflow-hidden')}>
      <button
        type="button"
        data-testid={`library-${[at.kind, at.id].filter(Boolean).join('-')}`}
        className="flex w-full flex-1 items-start gap-2 p-3 text-left hover:bg-muted"
        onClick={() => onAt(at)}
      >
        <span className="min-w-0 flex-1 space-y-0.5 text-xs">
          <span className="block text-sm font-medium">{title}</span>
          {detail && <span className="line-clamp-2">{detail}</span>}
          {small && <span className="block text-muted-foreground">{small}</span>}
          {badge && (
            <span className="block pt-1">
              <StatusBadge status={badge.status}>{badge.words}</StatusBadge>
            </span>
          )}
        </span>
        <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {!!lines.length && (
        <ul className="border-t py-1 text-xs">
          {lines.slice(0, LINES).map((line, index) => {
            const says = excerptOf(line.text, query)
            return (
              <li key={index}>
                <button
                  type="button"
                  className="w-full px-3 py-1.5 text-left hover:bg-muted"
                  onClick={() => onAt(line.at)}
                >
                  <span className="line-clamp-2">
                    {line.title}
                    {!!line.more && <span className="text-muted-foreground"> and {line.more} more like it</span>}
                  </span>
                  {says && <span className="line-clamp-2 text-muted-foreground">{says}</span>}
                </button>
              </li>
            )
          })}
          {lines.length > LINES && (
            <li className="px-3 py-1.5 text-muted-foreground">and {lines.length - LINES} more inside</li>
          )}
        </ul>
      )}
    </li>
  )
}

function OpenEntry({ at, onAt, ...shared }: Shared & { at: LibraryAt; onAt: (at: LibraryAt | 'index') => void }) {
  const { trip, now, photos, edit, phone } = shared
  if (at.kind === 'guide') {
    const guide = tripGuides(trip).find(({ id }) => id === at.id)
    return guide && <GuideView {...{ trip, guide, photos, edit, onAt }} item={at.item} />
  }
  if (at.kind === 'compare') {
    const comparison = trip.comparisons.find(({ id }) => id === at.id)
    return comparison && <ComparisonWindow {...{ trip, comparison, photos, phone }} item={at.item} />
  }
  if (at.kind === 'decision') {
    const decision = tripDecisions(trip).find(({ id }) => id === at.id)
    return decision && <OpenDecision {...shared} decision={decision} option={at.item} onBack={() => onAt('index')} />
  }
  if (at.kind === 'things')
    return (
      <ThingsWindow
        {...{ trip, now, photos, edit, phone }}
        thing={at.id ?? null}
        onThing={(id) => onAt({ kind: 'things', id: id ?? undefined })}
        onDay={shared.onDay}
        onMap={shared.onMap}
      />
    )
  if (at.kind === 'trips')
    return (
      <div className="mx-auto max-w-3xl">
        <WholeTrips
          {...{ trip, now, edit }}
          scenario={at.id ?? null}
          onScenario={(id) => onAt({ kind: 'trips', id: id ?? undefined })}
          onDecision={(id) => onAt({ kind: 'decision', id })}
        />
      </div>
    )
  return (
    <div className="mx-auto max-w-3xl divide-y px-4">
      {tripFindings(trip).map((about) => (
        <section key={libraryPath(about.at)} aria-label={about.title} className="space-y-3 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold">{about.title}</h3>
            <Button size="xs" variant="outline" className="shrink-0" onClick={() => onAt(about.at)}>
              {about.at.kind === 'decision' ? 'See the options' : 'See it'}
            </Button>
          </div>
          <FindingList findings={about.findings} />
        </section>
      ))}
    </div>
  )
}

/** A decision as its own window has it, with its options priced for this window. */
function OpenDecision({
  decision,
  option,
  onBack,
  trip,
  now,
  photos,
  edit,
  onTravel,
  onPlaces,
  onRates,
}: Omit<Shared, 'phone'> & { decision: TripDecision; option?: string; onBack: () => void }) {
  const rows = useMemo(() => compareOptions(trip, decision), [trip, decision])
  const [focused, setFocused] = useState<string | null>(option ?? null)
  return (
    <DecisionPanel
      wide
      {...{ trip, now, decision, rows, photos, focused, edit, onBack, onTravel, onPlaces, onRates }}
      onFocus={setFocused}
    />
  )
}
