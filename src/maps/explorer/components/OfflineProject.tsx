import { checkDeparture, departureScope } from '@/lib/fieldNotes/departure'
import { ProjectBasemaps } from './ProjectBasemaps'
import { bundleLimit, projectParts, projectReader, mapBounds, projectCamera } from '@/lib/fieldNotes/projectMaps'
import { PrepareTerrain } from './PrepareTerrain'
import { useState } from 'react'
import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { Effect } from 'effect'
import { Atom } from 'effect/reactivity'
import { LocalFiles, type LocalFile } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SidebarSection } from '@/components/ui/map-panels'
import { FileButton } from '@/components/ui/file-button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { field } from '@/components/field-notes/FieldEditors'
import { ScenePreview } from '@/components/field-notes/ScenePreview'
import { downloadBlob } from '@/lib/download'
import { saveFileAs } from '@/lib/saveFile'
import { openSession, inProject, writeProject, contents, mergeForms, withResource } from '@/lib/fieldNotes/project'
import { readFieldPreview } from '@/lib/fieldNotes/scene'
import { mergeNotes, noteBounds, maxFile } from '@/lib/fieldNotes/notebook'
import { projectAtom, notebookAtom, formsAtom, cameraAtom, jumpAtom, frameAtom, unsavedAtom } from '../state/fieldNotes'

const loadProjectAtom = toolRuntime
  .fn(({ file, resource }: { file: LocalFile; resource: boolean }) =>
    Effect.gen(function* () {
      if (file.size > (resource ? maxFile : bundleLimit))
        return yield* Effect.fail(Error(resource ? 'Choose a file up to 32 MiB.' : 'Choose a project up to 256 MiB.'))
      const { bytes } = yield* LocalFiles
      const attempt = <T,>(run: () => T) =>
        Effect.try({ try: run, catch: (e) => (e instanceof Error ? e : Error('Could not open the project.')) })
      if (resource) {
        const data = yield* bytes(file)
        return {
          resource: yield* attempt(() => readFieldPreview(new TextDecoder('utf-8', { fatal: true }).decode(data))),
          project: undefined,
        }
      }
      const reader = projectReader(file.size)
      let next = yield* attempt(() => reader.next())
      while (!next.done) {
        const part = yield* bytes(file, next.value)
        next = yield* attempt(() => reader.next(new Uint8Array(part)))
      }
      return { project: next.value, resource: undefined }
    }),
  )
  .pipe(Atom.withLabel('explorer:read-field-project'))

export function OfflineProject() {
  const [open, toggle] = useState(false)
  const [review, showReview] = useState<ReturnType<typeof checkDeparture>>()
  const [message, report] = useState('')
  const [read, load] = useOwnedRun(loadProjectAtom)
  const result = settledSuccess(read)
  const assets = useAtomValue(projectAtom),
    set = useAtomSet(projectAtom)
  const notes = useAtomValue(notebookAtom),
    put = useAtomSet(notebookAtom)
  const forms = useAtomValue(formsAtom),
    saveForms = useAtomSet(formsAtom)
  const camera = useAtomValue(cameraAtom) ?? undefined,
    jump = useAtomSet(jumpAtom),
    frame = useAtomSet(frameAtom),
    dirty = useAtomSet(unsavedAtom)
  const scope = inProject(assets)
  const project = {
    ...assets,
    notes: notes.filter((n) => scope.record(n.id)),
    forms: forms.filter(scope.template),
    camera,
  }
  const incoming = result?.project
  function install() {
    try {
      if (incoming) {
        const updated = mergeForms(forms, incoming.forms)
        const merged = mergeNotes(notes, incoming.notes)
        if (merged.length > 2000) throw Error('Too many field records to merge.')
        set(
          openSession(
            incoming,
            notes.map((n) => n.id),
            forms,
          ),
        )
        saveForms(updated)
        put(merged)
        const view = projectCamera(incoming)
        if (view) {
          frame(null)
          jump(view)
        } else if (incoming.maps?.[incoming.activeMap ?? -1]) frame(mapBounds(incoming.maps[incoming.activeMap!]))
        else if (incoming.notes.length) frame(noteBounds(incoming.notes))
      } else if (result?.resource) set(withResource(assets, result.resource))
      dirty(true)
      report('Loaded into this session. Save a project copy to keep changes.')
      load(Atom.Reset)
    } catch (e) {
      report((e as Error).message)
    }
  }
  async function save(as: boolean) {
    try {
      const packed = !!project.maps?.length
      const extension = packed ? 'zip' : 'json',
        mime = packed ? 'application/zip' : 'application/json'
      const name = assets.name.replace(/[^a-z0-9 _-]/gi, '_').trim() + '.pgmaps.' + extension
      const data = new Blob(
        packed
          ? projectParts(project).map((part) =>
              part.buffer instanceof ArrayBuffer
                ? new Uint8Array(part.buffer, part.byteOffset, part.length)
                : part.slice(),
            )
          : [writeProject(project)],
        { type: mime },
      )
      if (as) {
        const r = await saveFileAs({
          suggestedName: name,
          type: { mime, extension, description: 'Offline field project' },
          content: () => data,
        })
        if (r.outcome === 'cancelled') return
      } else downloadBlob(data, name)
      report('Project export prepared.')
    } catch (e) {
      report((e as Error).message)
    }
  }
  const polygons = project.notes.filter((n) => n.kind === 'polygon').map((n) => n.points)
  return (
    <SidebarSection title="Offline project">
      <Button variant="outline" size="sm" onClick={() => toggle(!open)}>
        {open ? 'Hide project files' : 'Project files'}
      </Button>
      {open && (
        <div className="mt-2 space-y-2">
          <input
            className={field}
            aria-label="Project name"
            maxLength={100}
            value={assets.name}
            onChange={(event) => set({ ...assets, name: event.target.value })}
          />
          <p className="text-xs">{contents(project)}</p>
          <Button size="sm" variant="outline" onClick={() => showReview(checkDeparture(project, assets.required))}>
            Check offline readiness
          </Button>
          {review && (
            <DialogShell
              title={review.problems.length ? 'Check before leaving' : 'Project checks passed'}
              subtitle={review.summary}
              onClose={() => showReview(undefined)}
            >
              <div className="space-y-3 text-sm">
                {review.problems.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5">
                    {review.problems.map((problem, i) => (
                      <li key={i}>{problem}</li>
                    ))}
                  </ul>
                )}
                <p>{departureScope}</p>
                <Button size="sm" onClick={() => showReview(undefined)}>
                  Done
                </Button>
              </div>
            </DialogShell>
          )}
          {assets.outside && (
            <Button size="sm" variant="outline" onClick={() => set({ ...assets, includeAll: !assets.includeAll })}>
              {assets.includeAll ? 'Use project and new records only' : 'Include other records and forms'}
            </Button>
          )}
          <div className="flex flex-wrap gap-2">
            {[false, true].map((resource) => (
              <FileButton
                key={String(resource)}
                label={resource ? 'Add project resource' : 'Open offline project'}
                disabled={read.waiting}
                accept={resource ? '.json' : '.zip,.json'}
                onFiles={(files) => {
                  report('')
                  load({ file: files[0], resource })
                }}
              >
                {resource ? 'Add terrain or photo layers' : 'Open project'}
              </FileButton>
            ))}
          </div>
          {!result && <ProjectBasemaps />}
          {!result && (
            <PrepareTerrain
              notes={project.notes}
              camera={camera}
              replace={!!assets.scene}
              install={(scene) => {
                set({ ...assets, scene })
                dirty(true)
                report('Terrain attached. Download the project to take it offline.')
              }}
            />
          )}
          {result && (
            <div className="space-y-2 rounded-md border p-2">
              <p>
                {incoming
                  ? incoming.name +
                    ' · ' +
                    contents(incoming) +
                    '. Merge notes and forms, replace ' +
                    incoming.notes.filter((n) => notes.some((o) => o.id === n.id)).length +
                    ' matching records and switch to these project files? Other records stay here.'
                  : 'format' in result.resource
                    ? 'Add this photo view?'
                    : assets.scene
                      ? 'Replace project terrain? Saved alignments require the original grid.'
                      : 'Add this terrain to the project?'}
              </p>
              <Button size="sm" onClick={install}>
                {incoming ? 'Merge project' : 'Add to project'}
              </Button>{' '}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  load(Atom.Reset)
                  report('')
                }}
              >
                Cancel
              </Button>
            </div>
          )}
          {assets.scene && (
            <div className="flex flex-wrap items-center gap-2">
              <ScenePreview
                polygons={polygons}
                title="View project terrain"
                resource={assets.scene}
                onLocate={([lng, lat]) => jump({ lng, lat, z: 16 })}
              />
              <ConfirmRemoveButton
                label="Remove terrain"
                question="Remove this terrain from the project?"
                onConfirm={() => set({ ...assets, scene: undefined })}
              >
                Remove
              </ConfirmRemoveButton>
            </div>
          )}
          {assets.sheets.map((s, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <ScenePreview
                polygons={polygons}
                resource={s}
                title={'Photo view ' + (i + 1)}
                onEdit={(edits) =>
                  set((p) => ({ ...p, sheets: p.sheets.map((v, j) => (j === i ? { ...v, edits } : v)) }))
                }
              />
              <ConfirmRemoveButton
                label={'Remove view ' + (i + 1)}
                question="Remove this photo view?"
                onConfirm={() => set({ ...assets, sheets: assets.sheets.filter((v) => v !== s) })}
              >
                Remove
              </ConfirmRemoveButton>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Includes {assets.outside && !assets.includeAll ? 'project and new' : 'all current'} records, coordinates,
            original photos, forms and attached files. Attached street tiles and PDF maps travel in a ZIP up to 256 MiB.
            Original PDFs include all pages. Remote services stay separate. Save before leaving.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void save(false)}>
              Download project
            </Button>
            <Button size="sm" variant="outline" onClick={() => void save(true)}>
              Save project as…
            </Button>
          </div>
          <p role="status">
            {read.waiting ? 'Reading project…' : failureText(read, 'Check the selected file.') || message}
          </p>
        </div>
      )}
    </SidebarSection>
  )
}
