/** One guide: its parts drawn by the page, or the page of the package it still is, and the way from that to parts. */
import { FileText, ListTree } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureCard } from '@/components/ui/disclosure'
import { scrollParent } from '@/lib/scrollParent'
import { shortDate } from '@/lib/tripOptions/format'
import { GUIDE_FORMAT, addGuide, guideBrief, removeGuide } from '@/lib/tripOptions/guideEdits'
import type { GuidePart } from '@/lib/tripOptions/guideParts'
import { cardSource } from '@/lib/tripOptions/guideView'
import type { LibraryAt } from '@/lib/tripOptions/library'
import type { TripGuide, TripOptions } from '@/lib/tripOptions/model'
import { readResearchText } from '@/lib/tripOptions/research'
import { compareOptions } from '@/lib/tripOptions/resolve'
import { AnswerForm } from './AnswerForm'
import type { GuideShared } from './GuideCards'
import { GuidePartView, partHolds } from './GuideParts'
import { GuideReader } from './GuideReader'
import type { Photos } from './PhotoViews'
import { YOU, type Edit } from './shared'

const NONE: GuidePart[] = []
/** With so many titles there is a list of them to jump by. */
const CONTENTS = 3

export function GuideView({
  trip,
  guide,
  item,
  photos,
  edit,
  onAt,
}: {
  trip: TripOptions
  guide: TripGuide
  /** The part or card to open at. */
  item?: string
  photos: Photos
  edit: Edit
  onAt: (at: LibraryAt | 'index') => void
}) {
  const { parts, file } = guide
  const [page, setPage] = useState(!parts)
  const [again, setAgain] = useState(false)
  const own = trip.work.guides?.some(({ id }) => id === guide.id)
  const reader = file && (
    <GuideReader
      trip={trip}
      file={file}
      title={guide.title}
      hash={parts ? undefined : item}
      onGuide={(id, hash) => onAt({ kind: 'guide', id, item: hash })}
    />
  )
  if (page && reader)
    return (
      <div className="flex min-h-0 flex-col sm:h-full">
        <div className="shrink-0 space-y-3 border-b px-3 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>The page as it came with the trip.</span>
            {parts ? (
              <Button size="xs" variant="outline" onClick={() => setPage(false)}>
                <ListTree aria-hidden /> Back to the guide
              </Button>
            ) : (
              <Button size="xs" variant="outline" aria-expanded={again} onClick={() => setAgain(!again)}>
                <ListTree aria-hidden /> Have it rebuilt
              </Button>
            )}
          </div>
          {again && !parts && (
            <div className="max-w-xl space-y-2 pb-2 text-xs">
              <p>
                An agent can make it again out of the parts every guide here is made of. It can then be searched, and
                its prices follow the trip. Give the agent the brief and the page.
              </p>
              <NewGuide trip={trip} again={guide.id} edit={edit} onAdded={() => setPage(false)} />
            </div>
          )}
        </div>
        <div className="min-h-0 sm:flex-1">{reader}</div>
      </div>
    )
  return (
    <PartsOf
      key={guide.id}
      {...{ trip, guide, item, photos, onAt }}
      actions={
        <>
          {file && (
            <Button size="xs" variant="ghost" onClick={() => setPage(true)}>
              <FileText aria-hidden /> Original page
            </Button>
          )}
          {own && (
            <ConfirmRemoveButton
              label={`Remove ${guide.title}`}
              question={file ? 'Go back to the page it was made from?' : 'Remove this guide?'}
              onConfirm={() => {
                onAt('index')
                void edit((t) => removeGuide(t, guide.id, YOU))
              }}
            />
          )}
        </>
      }
    />
  )
}

function PartsOf({
  trip,
  guide,
  item,
  photos,
  onAt,
  actions,
}: {
  trip: TripOptions
  guide: TripGuide
  item?: string
  photos: Photos
  onAt: (at: LibraryAt) => void
  actions: ReactNode
}) {
  const { parts = NONE } = guide
  const root = useRef<HTMLDivElement>(null)
  // A decision is priced through the whole trip, so once for all the cards about it.
  const rowsOf = useMemo(() => {
    const paths = parts
      .flatMap((part) => (part.type === 'cards' ? part.cards : []))
      .map((card) => cardSource(trip, card))
    const decisions = new Set(paths.flatMap((source) => (source?.option && source.decision) || []))
    const priced = new Map([...decisions].map((decision) => [decision.id, compareOptions(trip, decision)]))
    return (id: string) => priced.get(id) ?? []
  }, [trip, parts])
  const goTo = useCallback((id: string) => {
    const target = root.current?.querySelector<HTMLElement>(`#${CSS.escape(`guide-${id}`)}`)
    const list = target && scrollParent(target)
    // Under the way back, which stays at the top of what scrolls.
    if (target && list) list.scrollTop += target.getBoundingClientRect().top - list.getBoundingClientRect().top - 56
  }, [])
  useEffect(() => {
    if (!item) return
    // After the window has put its list at the top.
    const frame = requestAnimationFrame(() => goTo(item))
    return () => cancelAnimationFrame(frame)
  }, [item, goTo])
  const titled = parts.filter((part) => part.title && part.type !== 'note')
  const contents = titled.length >= CONTENTS
  const shared: GuideShared = { trip, photos, onAt, rowsOf, item }
  return (
    <div
      ref={root}
      className={
        contents
          ? 'mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-x-6 p-4 lg:grid-cols-[13rem_minmax(0,1fr)]'
          : 'mx-auto max-w-4xl p-4'
      }
    >
      {contents && (
        <nav aria-label="In this guide" className="mb-4 lg:sticky lg:top-14 lg:mb-0 lg:self-start">
          <ul className="flex gap-1 overflow-x-auto lg:flex-col">
            {titled.map(({ id, title }) => (
              <li key={id} className="shrink-0">
                <Button
                  size="xs"
                  variant="ghost"
                  className="border lg:h-auto lg:w-full lg:justify-start lg:border-0 lg:py-1.5 lg:text-left lg:whitespace-normal"
                  onClick={() => goTo(id)}
                >
                  {title}
                </Button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="min-w-0 space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-64 space-y-0.5">
            {guide.summary && <p className="text-sm">{guide.summary}</p>}
            {guide.checked && (
              <p className="text-xs text-muted-foreground">
                Looked up {shortDate(guide.checked)} {guide.checked.slice(0, 4)}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">{actions}</div>
        </header>
        {foldedTogether(parts).map((run) => (
          <div key={run[0].id} className="space-y-2">
            {run.map((part) => (
              <Part key={part.id} part={part} {...shared} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Folded parts in a row belong together, closer than the parts around them. */
function foldedTogether(parts: GuidePart[]): GuidePart[][] {
  const runs: GuidePart[][] = []
  for (const part of parts) {
    const last = runs.at(-1)
    if (part.fold && last?.[0].fold) last.push(part)
    else runs.push([part])
  }
  return runs
}

const holdsItem = (part: GuidePart, item?: string) =>
  !!item && (part.id === item || (part.type === 'cards' && part.cards.some(({ id }) => id === item)))

function Part({ part, ...shared }: GuideShared & { part: GuidePart }) {
  const [open, setOpen] = useState(!part.fold || holdsItem(part, shared.item))
  const drawn = <GuidePartView part={part} {...shared} />
  if (part.fold && part.title)
    return (
      <section id={`guide-${part.id}`}>
        <DisclosureCard title={part.title} summary={partHolds(part)} open={open} onOpenChange={setOpen}>
          {open && <div className="space-y-3 pt-1">{drawn}</div>}
        </DisclosureCard>
      </section>
    )
  return (
    <section id={`guide-${part.id}`} aria-label={part.title} className="space-y-3">
      {part.title && part.type !== 'note' && <h3 className="text-base font-semibold">{part.title}</h3>}
      {drawn}
    </section>
  )
}

/** The brief for a guide, and its answer taken in. With `again` it is for one that is there already. */
export function NewGuide({
  trip,
  about,
  again,
  edit,
  onAdded,
}: {
  trip: TripOptions
  about?: string
  again?: string
  edit: Edit
  onAdded: (id: string) => void
}) {
  return (
    <AnswerForm
      format={GUIDE_FORMAT}
      add="Add the guide"
      brief={() => guideBrief(trip, about, again)}
      onAnswer={async (text) => {
        let id = ''
        await edit((now) => {
          const answer = readResearchText(text)
          const added = addGuide(now, again && typeof answer === 'object' ? { ...answer, id: again } : answer, YOU)
          id = added.id
          return added.trip
        })
        onAdded(id)
      }}
    />
  )
}
