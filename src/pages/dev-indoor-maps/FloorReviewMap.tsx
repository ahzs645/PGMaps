import { useMemo, useState } from 'react'
import { useAtom } from '@effect/atom-react'
import { ArrowLeft, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { useRead } from '@/lib/state/web/hooks'
import { downloadText } from '@/lib/download'
import {
  exportDecisions,
  initialDecisions,
  kinds,
  optionsFor,
  queues,
  reviewPins,
  type ReviewFile,
  type Decision,
} from './floorReview'
import { ReviewDrawing } from './ReviewDrawing'
import { WallLabelPage } from './WallLabelPage'
import { decisionsAtom, reviewFileAtom } from './state/review'

export default function FloorReviewMap() {
  const [params] = useSearchParams()
  return params.get('queue') === 'walls' ? <WallLabelPage /> : <DecisionReview />
}

function DecisionReview() {
  const [params] = useSearchParams()
  const queue = params.get('queue')
  const { data, error, retry } = useRead(
    reviewFileAtom(queue === 'vestibules' || queue === 'surfaces' ? queue : 'floor'),
  )
  if (error)
    return (
      <InlineAlert title="Floor review unavailable" tone="warning">
        Open this page on the local server with the private floor scan.
        <Button variant="outline" size="sm" onClick={retry}>
          Retry
        </Button>
      </InlineAlert>
    )
  return data ? (
    <Review key={data.revision} file={data} />
  ) : (
    <p role="status" className="p-4">
      Opening floor plans…
    </p>
  )
}

function Review({ file }: { file: ReviewFile }) {
  const pins = useMemo(() => reviewPins(file), [file])
  const [params, write] = useSearchParams()
  const asked = pins.find((p) => p.item.id === params.get('item'))
  const [filter, setFilter] = useState<string>(
    asked?.item.status ??
      (pins.some((p) => p.item.status === 'review')
        ? 'review'
        : pins.some((p) => p.item.status === 'resolved')
          ? 'resolved'
          : ''),
  )
  const surfaces = params.get('queue') === 'surfaces'
  const [floor, setFloor] = useState('')
  const [kind, setKind] = useState('')
  const [search, setSearch] = useState('')
  const [original, setOriginal] = useState(false)
  const [{ values: edits, saved }, save] = useAtom(decisionsAtom(file.revision))
  const defaults = useMemo(() => initialDecisions(file), [file])
  const values = { ...defaults, ...edits }
  const query = search.toLowerCase().trim()
  const list = pins.filter(
    ({ item, sheet }) =>
      (!filter || item.status === filter) &&
      (!kind || item.kind === kind) &&
      (!floor || sheet.title === floor) &&
      [item.name, item.use, sheet.title].join(' ').toLowerCase().includes(query),
  )
  const current = list.find((p) => p === asked) ?? list[0]
  const pos = list.indexOf(current)
  const done = list.filter(({ item }) => values[item.id]?.answer).length
  const next = list
    .slice(pos + 1)
    .concat(list.slice(0, pos))
    .find((p) => !values[p.item.id]?.answer)
  function go(id: string) {
    const nextParams = new URLSearchParams(params)
    if (id) nextParams.set('item', id)
    else nextParams.delete('item')
    write(nextParams, { replace: true })
  }
  function chooseQueue(value: string) {
    setFilter(value)
    setKind('')
    setFloor('')
    setSearch('')
    go('')
  }
  const item = current?.item
  const decision = values[item?.id] ?? { note: '', answer: '' }
  function update(change: Partial<Decision>) {
    if (surfaces && change.answer) setOriginal(change.answer === 'Restore detail' || change.answer === 'Check drawing')
    save({ ...edits, [item.id]: { ...decision, ...change } })
  }
  const answered = pins.filter((p) => values[p.item.id]?.answer || values[p.item.id]?.note.trim())
  const filters = (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <SelectField
          fieldClassName="flex-1"
          label="Status"
          value={filter}
          onChange={(e) => chooseQueue(e.target.value)}
        >
          <option value="">All statuses</option>
          {Object.entries(queues)
            .filter(([key]) => pins.some((p) => p.item.status === key))
            .map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
        </SelectField>
        <SelectField
          fieldClassName="flex-1"
          label="Feature"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value)
            setFloor('')
            go('')
          }}
        >
          <option value="">All features</option>
          {Object.entries(kinds).map(([key, name]) => {
            const count = pins.filter((p) => (!filter || p.item.status === filter) && p.item.kind === key).length
            return count ? (
              <option key={key} value={key}>
                {name}
              </option>
            ) : null
          })}
        </SelectField>
      </div>
      {surfaces && (
        <SelectField
          label="Floor plan"
          value={floor}
          onChange={(e) => {
            setFloor(e.target.value)
            go('')
          }}
        >
          <option value="">All floor plans</option>
          {Array.from(new Set(pins.map((p) => p.sheet.title))).map((title) => {
            const count = pins.filter(
              (p) =>
                p.sheet.title === title && (!filter || p.item.status === filter) && (!kind || p.item.kind === kind),
            ).length
            return (
              <option key={title} value={title} disabled={!count}>
                {title} ({count})
              </option>
            )
          })}
        </SelectField>
      )}
      <FormField label="Find a room or sheet">
        <input
          className={FORM_INPUT_CLASS}
          type="search"
          value={search}
          placeholder="Room number or floor"
          onChange={(e) => {
            setSearch(e.target.value)
            go('')
          }}
        />
      </FormField>
    </div>
  )
  return (
    <div className="flex h-full min-h-0 flex-col bg-background pt-[var(--pgmaps-toolbar-top)] md:pt-0">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=plan">
            <ArrowLeft /> Campus
          </Link>
        </Button>
        <h1 className="text-sm font-semibold sm:text-base">
          {surfaces ? 'Surface review' : params.get('queue') === 'vestibules' ? 'Vestibule review' : 'Floor review'}
        </h1>
        <Button
          size="sm"
          variant="outline"
          disabled={!answered.length}
          onClick={() => downloadText(exportDecisions(file, values), 'unbc-map-decisions.json', 'application/json')}
        >
          <Download /> Export ({answered.length})
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <aside className="flex max-h-[48%] shrink-0 flex-col gap-4 overflow-auto border-t p-4 md:max-h-none md:w-[23rem] md:border-t-0 md:border-r">
          <div className="hidden md:block">{filters}</div>
          {current ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Previous pin"
                  disabled={list.length < 2}
                  onClick={() => go(list[(pos + list.length - 1) % list.length].item.id)}
                >
                  <ChevronLeft />
                </Button>
                <span className="text-sm font-medium tabular-nums">
                  {pos + 1} of {list.length} · {done} answered
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Next pin"
                  disabled={list.length < 2}
                  onClick={() => go(list[(pos + 1) % list.length].item.id)}
                >
                  <ChevronRight />
                </Button>
              </div>
              <div aria-live="polite" className="space-y-1">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {queues[item.status]} · {kinds[item.kind]}
                </p>
                <h2 className="text-xl font-semibold leading-tight">{item.name}</h2>
                {item.use && <p className="text-sm font-medium">{item.use}</p>}
                <p className="pt-1 text-sm leading-relaxed text-muted-foreground">{item.note}</p>
                {item.accepted && <p className="text-sm">Applied decision · {item.accepted}</p>}
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Your decision">
                {optionsFor(item).map((answer) => (
                  <Button
                    key={answer}
                    variant={answer === decision.answer ? 'default' : 'outline'}
                    aria-pressed={answer === decision.answer}
                    size="sm"
                    onClick={() => update({ answer: answer === decision.answer ? '' : answer })}
                  >
                    {answer}
                  </Button>
                ))}
              </div>
              <FormField label="Your notes">
                <input
                  className={FORM_INPUT_CLASS}
                  value={decision.note}
                  onChange={(e) => update({ note: e.target.value })}
                  placeholder="Correction or other detail"
                />
              </FormField>
              <Button size="sm" disabled={!next} onClick={() => next && go(next.item.id)}>
                Next unanswered <ChevronRight />
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {saved
                  ? 'Decisions stay in this browser. Export to share them.'
                  : 'Storage unavailable. Export before leaving.'}{' '}
                {surfaces
                  ? 'Preview only. Exported changes need a checked rebuild.'
                  : 'Reviewing a pin leaves the map and routes unchanged.'}
              </p>
            </>
          ) : (
            <div className="space-y-2 text-sm">
              No pins match these filters.{' '}
              <Button size="sm" variant="outline" onClick={() => chooseQueue('')}>
                Show all
              </Button>
            </div>
          )}
          <div className="md:hidden">{filters}</div>
          {list.length > 1 && (
            <SelectField label="Jump to pin" value={item.id} onChange={(e) => go(e.target.value)}>
              {list.map(({ item: p }, i) => (
                <option key={p.id} value={p.id}>
                  {i + 1}. {p.name} {values[p.id]?.answer ? '✓' : ''}
                </option>
              ))}
            </SelectField>
          )}
        </aside>
        {current && (
          <ReviewDrawing
            key={item.id}
            item={item}
            sheet={current.sheet}
            pins={list.filter((p) => p.sheet === current.sheet).map((p) => p.item)}
            go={go}
            original={original}
            setOriginal={setOriginal}
            preview={decision.answer === 'Simplify finish' && item.status === 'review' ? item.finish : undefined}
          />
        )}
      </div>
    </div>
  )
}
