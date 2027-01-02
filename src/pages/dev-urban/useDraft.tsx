import { useEffect, useRef, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import type { StudioProject } from './project'
import { dropDraftAtom, keepDraftAtom, lastDraftAtom } from './state/library'

/** Undo brings the same records back, so identity tells an edit from a return to the saved copy. */
const sameWork = (a: StudioProject, b: StudioProject) =>
  a.scenario === b.scenario &&
  a.street === b.street &&
  a.name === b.name &&
  a.colorMode === b.colorMode &&
  (a.areas === b.areas || (!a.areas?.length && !b.areas?.length))

const savedTime = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'short' })

/**
 * Keeps a recovery copy of unsaved edits, and offers the one an earlier visit left. Each visit has
 * its own copy, so editing before answering the offer, or in a second tab, replaces nothing.
 */
export function useDraft({
  project,
  ready,
  onRestore,
}: {
  project: StudioProject
  ready: boolean
  onRestore: (project: StudioProject) => void
}) {
  const [visit] = useState(() => crypto.randomUUID())
  const [clean, setClean] = useState<StudioProject | null>(null)
  const [answered, setAnswered] = useState(false)
  const replaces = useRef<string | undefined>(undefined)
  const wrote = useRef(false)
  const last = useRead(lastDraftAtom)
  const [kept, keep] = useOwnedRun(keepDraftAtom)
  const drop = useAtomSet(dropDraftAtom)
  // The first settled study, a sample and an opened project are all somebody's saved copy already.
  if (ready && !clean) setClean(project)
  const edited = !!clean && !sameWork(clean, project)
  const stored = kept._tag === 'Success' && !kept.waiting && sameWork(kept.value, project)
  const failed = kept._tag === 'Failure' && !kept.waiting

  const latest = useRef(project)
  useEffect(() => {
    latest.current = project
  })
  const { scenario, street, name, colorMode, areas } = project
  useEffect(() => {
    if (edited) {
      wrote.current = true
      keep({ id: visit, project: latest.current, replaces: replaces.current })
    } else if (wrote.current) {
      wrote.current = false
      keep(Atom.Interrupt)
      drop(visit)
    }
  }, [edited, scenario, street, name, colorMode, areas, visit, keep, drop])

  // Only the moments before a copy is written, or a browser that refuses one, can lose work.
  const exposed = edited && !stored
  useEffect(() => {
    if (!exposed) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [exposed])

  const offer = !answered && ready ? last.data : null
  return {
    edited,
    /** The project now open is the saved copy: after opening one, or loading a sample. */
    settle: () => setClean(null),
    saved: (saved: StudioProject) => setClean(saved),
    notice: (
      <>
        {offer && (
          <InlineAlert tone="info">
            <div role="status" className="space-y-2">
              <p>
                Unsaved work from {savedTime.format(new Date(offer.savedAt))}: {offer.project.name},{' '}
                {offer.project.scenario.proposed.length} buildings.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setAnswered(true)
                    // Removed only once this visit has written its own copy.
                    replaces.current = offer.id
                    onRestore(offer.project)
                  }}
                >
                  Restore
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setAnswered(true)
                    drop(offer.id)
                  }}
                >
                  Discard
                </Button>
              </div>
            </div>
          </InlineAlert>
        )}
        {edited && failed && (
          <InlineAlert tone="warning">
            This browser could not keep a recovery copy. Export project JSON before leaving.
          </InlineAlert>
        )}
      </>
    ),
  }
}
