import { useEffect, useEffectEvent, useState } from 'react'
import { ChevronRight, CircleCheck, MapPin, RefreshCw, TriangleAlert } from 'lucide-react'
import { RibbonTaskPane } from '@/components/interfaces/RibbonTaskPane'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import { runChecks, type Check, type Checked } from './registry'

/** How many are listed before asking for the rest. */
const FIRST = 20

/** Check the map: what the steps' checks find, with a way to each. */
export default function ProblemPane({
  checks,
  revision,
  onClose,
  onMap,
}: {
  checks: readonly Check[]
  /** Changes when the data does, and the checks run again. */
  revision: unknown
  onClose: () => void
  /** The map is wanted, which a phone's sheet covers. */
  onMap: () => void
}) {
  const [results, setResults] = useState<readonly Checked[]>([])
  const [running, setRunning] = useState(true)
  const [again, setAgain] = useState(0)
  const start = useEffectEvent((signal: AbortSignal) => {
    setRunning(true)
    const before = new Map<string, Checked>()
    void runChecks(checks, {
      signal,
      // What was found last time stays until its check has run again, so the list does not jump.
      onDone: (done) => {
        for (const result of done) before.set(result.check.id, result)
        setResults((last) =>
          checks.flatMap(({ id }) => before.get(id) ?? last.find(({ check }) => check.id === id) ?? []),
        )
      },
    }).then((done) => done && setRunning(false))
  })
  useEffect(() => {
    const stop = new AbortController()
    // A run of typing or nudging is one change to check.
    const timer = setTimeout(() => start(stop.signal), 250)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [revision, again, checks.length])
  const found = results.filter(({ problems, failed }) => problems.length || failed)
  const clear = results.filter(({ problems, failed }) => !problems.length && !failed)
  const total = results.reduce((sum, { problems }) => sum + problems.length, 0)
  return (
    <RibbonTaskPane
      title="Check the map"
      subtitle={
        running
          ? 'Checking…'
          : total
            ? total + (total === 1 ? ' thing to look at' : ' things to look at')
            : 'Nothing found'
      }
      actions={
        <Button
          size="icon"
          variant="ghost"
          aria-label="Check again"
          title="Check again"
          disabled={running}
          onClick={() => setAgain((n) => n + 1)}
        >
          <RefreshCw className={cn(running && 'motion-safe:animate-spin')} />
        </Button>
      }
      onClose={onClose}
    >
      <div className="space-y-2 px-3 pb-3" data-testid="problem-list" aria-busy={running}>
        <p role="status" className="sr-only">
          {running ? 'Checking the map' : total + ' things to look at'}
        </p>
        {found.map((result) => (
          <Found key={result.check.id} {...result} onMap={onMap} />
        ))}
        {!running && !found.length && <InlineAlert title="Nothing to fix">Every check came back clear.</InlineAlert>}
        {clear.length > 0 && (
          <section aria-label="Clear" className="pt-2">
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">Nothing found</h3>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {clear.map(({ check }) => (
                <li key={check.id} className="flex items-center gap-1.5">
                  <CircleCheck
                    className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  {check.title}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </RibbonTaskPane>
  )
}

function Found({ check, problems, failed, onMap }: Checked & { onMap: () => void }) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const shown = all ? problems : problems.slice(0, FIRST)
  return (
    <section className="overflow-hidden rounded-lg border bg-background" data-check={check.id}>
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => setOpen(!open)}
      >
        <TriangleAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <span className="min-w-0 flex-1">{check.title}</span>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">
          {failed ? 'Not checked' : problems.length}
        </span>
        <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground', open && 'rotate-90')} aria-hidden="true" />
      </button>
      {open && (
        <div className="border-t">
          <p className="px-3 py-2 text-xs leading-5 text-muted-foreground">
            {failed ? 'This check stopped before it was done. ' : ''}
            {check.explain}
          </p>
          <ul>
            {shown.map(({ id, name, message, show, open: openIt }) => (
              <li key={id} className="border-t px-3 py-2 text-sm">
                <span className="block break-words font-medium">{name}</span>
                {message && <span className="block text-xs text-muted-foreground">{message}</span>}
                {(show || openIt) && (
                  <span className="mt-1.5 flex flex-wrap gap-2">
                    {show && (
                      <Button
                        size="xs"
                        variant="outline"
                        aria-label={'Show on map: ' + name}
                        onClick={() => {
                          onMap()
                          show()
                        }}
                      >
                        <MapPin /> Show on map
                      </Button>
                    )}
                    {openIt && (
                      <Button size="xs" variant="outline" aria-label={'Open: ' + name} onClick={openIt}>
                        Open
                      </Button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {shown.length < problems.length && (
            <div className="border-t p-2">
              <Button size="xs" variant="ghost" onClick={() => setAll(true)}>
                Show all {problems.length}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
