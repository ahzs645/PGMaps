import { useState } from 'react'
import { Effect } from 'effect'
import { Atom } from 'effect/reactivity'
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { LocalFiles, type LocalFile } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { mergeNotes, maxFile, largeFile, type FieldNote } from '@/lib/fieldNotes/notebook'
import { readRevisions, writeRevision, incomingCopies, revisionTitle, type History } from '@/lib/fieldNotes/revisions'
import { AppSelect } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { downloadText } from '@/lib/download'
import { SidebarSection } from '@/components/ui/map-panels'
const historyAtom = Atom.make<History>([]).pipe(Atom.keepAlive, Atom.withLabel('field:team-history'))
const readAtom = toolRuntime
  .fn((file: LocalFile) =>
    Effect.gen(function* () {
      if (file.size > maxFile) return yield* Effect.fail(Error(largeFile))
      const { bytes } = yield* LocalFiles
      const data = yield* bytes(file)
      return yield* Effect.try({
        try: () => readRevisions(new TextDecoder().decode(data)),
        catch: (e) => (e instanceof Error ? e : Error('Check the team file.')),
      })
    }),
  )
  .pipe(Atom.withLabel('field:read-team'))
export function TeamFiles({ notes, apply }: { notes: FieldNote[]; apply: (next: FieldNote[]) => void }) {
  const history = useAtomValue(historyAtom),
    set = useAtomSet(historyAtom)
  const [read, open] = useOwnedRun(readAtom)
  const [error, fail] = useState('')
  const [index, pick] = useState('0')
  const incoming = settledSuccess(read)
  const list = incoming ?? history
  const selected = list[Number(index)] ?? list[0]
  const matches = selected?.notes.filter((incoming) => notes.some((n) => n.id === incoming.id)).length
  const problem = error || failureText(read, 'Could not read this team file.')
  function merge(copy: boolean) {
    const items = copy
      ? incomingCopies(
          selected.notes,
          notes.map((n) => n.id),
          () => crypto.randomUUID(),
        )
      : selected.notes
    apply(mergeNotes(notes, items))
    set(list)
    open(Atom.Reset)
    fail('')
  }
  function save() {
    try {
      const data = writeRevision(notes, history, new Date().toISOString())
      downloadText(data, 'Field-team-v' + (history.length + 1) + '.json', 'application/json')
      set(readRevisions(data))
      fail('')
      pick('0')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <SidebarSection title="Team revisions">
      <div className="space-y-2 text-sm">
        <p className="text-xs text-muted-foreground">
          Sync manually with a shared file. Each revision includes all notes, original photos and locations. Even
          deleted items can appear in earlier versions.
        </p>
        <div className="flex flex-wrap gap-2">
          <FileButton
            label="Open team history"
            accept=".json"
            onFiles={(f) => {
              fail('')
              pick('0')
              open(f[0])
            }}
          >
            Open history
          </FileButton>
          {!incoming && !!notes.length && (
            <Button size="sm" variant="outline" onClick={save}>
              Download v{history.length + 1}
            </Button>
          )}
        </div>
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
        {selected && (
          <>
            <AppSelect
              value={index}
              options={list.map((r, i) => ({ value: String(i), label: revisionTitle(r, i, list.length) }))}
              triggerAriaLabel="Team revision"
              onValueChange={pick}
            />
            <p>
              {selected.notes.length - matches} new · {matches} matching IDs. Unrelated notes stay on this map.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="xs" onClick={() => merge(false)}>
                {matches ? 'Replace matches' : 'Add revision'}
              </Button>
              {!!matches && (
                <Button size="xs" variant="outline" onClick={() => merge(true)}>
                  Keep both
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  if (incoming) open(Atom.Reset)
                  else set([])
                  pick('0')
                  fail('')
                }}
              >
                {incoming ? 'Cancel' : 'Detach history'}
              </Button>
            </div>
          </>
        )}
      </div>
    </SidebarSection>
  )
}
