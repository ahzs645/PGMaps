import { DialogShell } from '@/components/ui/dialog-shell'
import { useLayerChoice } from '@/components/field-notes/useLayerChoice'
import { newDraft } from './useFieldCommands'
import { useState, useEffect } from 'react'
import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { ArrowLeft, Camera, Download, FolderOpen, MapPin, NotebookPen, Pentagon, Route, Undo2 } from 'lucide-react'
import { PhotoEditor, AnswerForm, field } from '@/components/field-notes/FieldEditors'
import { TeamFiles } from '@/components/field-notes/TeamFiles'
import { ScenePreview } from '@/components/field-notes/ScenePreview'
import { TrackStatsDetails } from '@/components/field-notes/TrackStatsDetails'
import { webMatch } from '@/components/field-notes/webMatch'
import { OfflineProject } from './OfflineProject'
import { cameraAtom, photoPointAtom, projectAtom, jumpAtom } from '../state/fieldNotes'
import { FieldSharing } from './FieldSharing'
import { palette, album, photos, maxPhotos } from '@/lib/fieldNotes/markup'
import { fillForm, formError, relatedOptions } from '@/lib/fieldNotes/forms'
import { geometryError } from '@/lib/fieldNotes/geometry'
import { MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { AppSelect } from '@/components/ui/select'
import { MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { gpx, gisCollection } from '@/lib/fieldNotes/interchange'
import { downloadBlob, downloadText } from '@/lib/download'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import {
  categories,
  maxPoints,
  mergeNotes,
  noteBounds,
  serializeNotes,
  validGeometry,
  type FieldNote,
} from '@/lib/fieldNotes/notebook'
import { removeSketchVertex } from '@/lib/geo/mapSketch'
import { cycleVertex, describeMeasurement } from '@/lib/fieldNotes/drawing'
import { formsAtom, notebookAtom, draftAtom, frameAtom, unsavedAtom, readFieldFileAtom } from '../state/fieldNotes'

const names = { point: 'Point', line: 'Line', polygon: 'Polygon', track: 'GPS track' }
const icons = { point: MapPin, line: Route, polygon: Pentagon, track: Route }
const fileType = { extension: '.geojson', mime: 'application/geo+json', description: 'PGMaps field notes' }
const filename = 'Field-notes.geojson'
function encodePhoto(data: ArrayBuffer) {
  const bytes = new Uint8Array(data)
  let value = ''
  for (let start = 0; start < bytes.length; start += 16384)
    value += String.fromCharCode(...bytes.subarray(start, start + 16384))
  return btoa(value)
}

function describe(n: FieldNote, drawing = false) {
  if (n.kind === 'point')
    return n.points.length
      ? n.points[0]
          .slice()
          .reverse()
          .map((v) => v.toFixed(5))
          .join(', ')
      : 'Click the map to place a point.'
  return [n.points.length + ' vertices', describeMeasurement(n, drawing ? 'drawing' : 'complete')]
    .filter(Boolean)
    .join(' · ')
}

export function FieldNotesPanel({ back, embedded = false }: { back: () => void; embedded?: boolean }) {
  const centre = useAtomValue(cameraAtom)
  const markPhotoPoint = useAtomSet(photoPointAtom)
  const project = useAtomValue(projectAtom)
  const jump = useAtomSet(jumpAtom)
  const forms = useAtomValue(formsAtom)
  const notes = useAtomValue(notebookAtom)
  const setNotes = useAtomSet(notebookAtom)
  const draft = useAtomValue(draftAtom)
  const setDraft = useAtomSet(draftAtom)
  const setFrame = useAtomSet(frameAtom)
  const dirty = useAtomValue(unsavedAtom)
  const setDirty = useAtomSet(unsavedAtom)
  const { choose, review } = useLayerChoice()
  const [packing, pack] = useState(false)
  const [error, setError] = useState('')
  const [read, open] = useOwnedRun(readFieldFileAtom)
  const result = settledSuccess(read)
  const problem = error || failureText(read, 'Could not read this file.')
  const pending = notes.length && result?.notes?.length ? result.notes : undefined
  const item = draft?.item.submission
    ? { ...draft.item, submission: fillForm(draft.item.submission, draft.item) }
    : draft?.item
  const existing = notes.find((n) => n.id === item?.id)
  function start(kind: FieldNote['kind']) {
    setError('')
    setDraft(newDraft(kind))
  }
  function patch(changes: Partial<FieldNote>, drawing?: boolean) {
    setDraft((d) =>
      d
        ? {
            ...d,
            snapped: changes.points ? false : d.snapped,
            vertex: drawing === undefined ? d.vertex : undefined,
            item: { ...d.item, ...changes },
            drawing: drawing ?? d.drawing,
          }
        : null,
    )
  }
  function pick(file: File, photo: boolean) {
    setError('')
    open({
      file,
      binary:
        !photo && /\.zip$/i.test(file.name)
          ? async (data) =>
              (await import('@/lib/fieldNotes/shapefileReader')).readShapefiles(
                new Uint8Array(data),
                () => crypto.randomUUID(),
                new Date().toISOString(),
                choose,
              )
          : !photo && /\.gpkg$/i.test(file.name)
            ? async (data) => (await import('@/components/field-notes/openPackage')).openPackage(data, forms, choose)
            : !photo && /\.fit$/i.test(file.name)
              ? async (data) => {
                  const watch = await import('@/lib/fieldNotes/watch')
                  const tracks = watch.fitTracks(new Uint8Array(data))
                  return watch.watchNotes(tracks, () => crypto.randomUUID(), new Date().toISOString())
                }
              : undefined,
      photo,
      capture: photo ? async (data) => (await import('./readCapture')).readCapture(data) : undefined,
      newId: () => crypto.randomUUID(),
      at: new Date().toISOString(),
      decode: photo ? encodePhoto : (data) => new TextDecoder('utf-8', { fatal: true }).decode(data),
    })
  }
  useEffect(() => {
    if (!result || pending) return
    open(Atom.Reset)
    if (result.image) {
      const image = result.image
      setDraft((d) =>
        d
          ? {
              ...d,
              item: { ...d.item, ...album('image', [...photos('image', d.item), { image, capture: result.capture }]) },
            }
          : null,
      )
    } else if (result.notes?.length) {
      const incoming = result.notes
      setNotes(incoming)
      setFrame(noteBounds(incoming))
    }
  }, [result, open, setDraft, pending, setNotes, setFrame])
  function close() {
    setDraft(null)
    open(Atom.Reset)
    setError('')
  }
  function commit(updated: FieldNote[]) {
    setNotes(updated)
    setDirty(updated.length > 0)
    close()
  }
  function download(items: FieldNote[]) {
    try {
      downloadText(serializeNotes(items), filename, fileType.mime)
      if (items === notes) setDirty(false)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  async function packageNotes() {
    pack(true)
    try {
      const [{ loadSqlJs }, { writeGeoPackage }, { layersFromGeoJson }] = await Promise.all([
        import('@/lib/browserSqlite'),
        import('@/lib/gis/geoPackage'),
        import('@/lib/gis/layers'),
      ])
      const { layers, warnings } = layersFromGeoJson(gisCollection(notes), { name: 'field_notes' })
      const result = writeGeoPackage(await loadSqlJs(), layers)
      downloadBlob(
        new Blob([new Uint8Array(result.bytes)], { type: 'application/geopackage+sqlite3' }),
        'Field-notes.gpkg',
      )
      setError([...warnings, ...result.warnings].join(' '))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      pack(false)
    }
  }
  const issue = item && geometryError(item)
  const valid = item && validGeometry(item) && !issue
  const pictures = item ? photos('image', item) : []
  const attachPhoto = pictures.length < maxPhotos && (
    <FileButton
      label="Attach photo"
      disabled={read.waiting}
      accept="image/jpeg,image/png,image/webp"
      onFiles={(files) => pick(files[0], true)}
    >
      <Camera />
      Add photo
    </FileButton>
  )
  const matches = pending?.filter((n) => notes.some((p) => p.id === n.id)).length
  return (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Field notes"
      icon={NotebookPen}
      subtitle={draft ? 'Add a note, photo or drawing.' : 'Work locally. Download a copy to keep or share.'}
      actions={
        !draft ? (
          <Button size="xs" variant="outline" onClick={back}>
            <ArrowLeft />
            {embedded ? 'Map' : 'Explorer'}
          </Button>
        ) : undefined
      }
    >
      {review && (
        <DialogShell title="Choose feature layers" subtitle="Import editable copies in WGS84." onClose={review.cancel}>
          <div className="space-y-3 text-sm">
            {review.layers.map((l) => (
              <label key={l.name} className="flex items-center gap-2 break-words">
                <input
                  type="checkbox"
                  checked={review.selected.includes(l.name)}
                  disabled={!!l.problem}
                  onChange={() => review.toggle(l.name)}
                />
                {l.name} · {l.crs} {l.problem ?? ''}
              </label>
            ))}
            <Button disabled={!review.selected.length} onClick={review.accept}>
              Import selected layers
            </Button>
          </div>
        </DialogShell>
      )}
      {problem && (
        <p role="alert" className="p-3 text-sm text-danger">
          {problem}
        </p>
      )}
      {read.waiting && (
        <p role="status" className="p-3 text-sm">
          Reading file…
        </p>
      )}
      {item && draft ? (
        <SidebarSection title={names[item.kind]}>
          <div className="space-y-3 text-sm" key={item.id}>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                disabled={!valid || read.waiting || !!formError(item.submission)}
                size="sm"
                onClick={() => commit(mergeNotes(notes, [item]))}
              >
                Save note
              </Button>
              {!existing && item.kind !== 'track' && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!valid || read.waiting || !!formError(item.submission)}
                  onClick={() => {
                    const next = newDraft(item.kind)
                    if (item.submission) next.item.submission = { form: item.submission.form, answers: {} }
                    commit(mergeNotes(notes, [item]))
                    setDraft(next)
                  }}
                >
                  Save &amp; next
                </Button>
              )}
              <Button disabled={read.waiting} size="sm" variant="outline" onClick={close}>
                Cancel
              </Button>
              {existing && (
                <ConfirmRemoveButton
                  label="Delete note"
                  question="Delete this item and its photos?"
                  onConfirm={() => commit(notes.filter((n) => n.id !== item.id))}
                />
              )}
            </div>
            {draft.photoFirst && attachPhoto}
            <div className="space-y-2 rounded-md bg-muted p-3">
              <p>{describe(item, draft.drawing)}</p>
              {issue && <p className="text-danger">{issue}</p>}
              {item.kind === 'track' && <TrackStatsDetails note={item} />}
              {item.kind !== 'track' && (
                <>
                  <Button
                    variant="outline"
                    size="xs"
                    aria-pressed={!!draft.snap}
                    onClick={() => setDraft({ ...draft, snap: !draft.snap, snapped: false })}
                  >
                    {draft.snap ? 'Snapping on · 5 m' : 'Snap to saved vertices'}
                  </Button>
                  {draft.snapped && <p>Snapped to a saved vertex.</p>}
                  {item.kind !== 'point' && item.points.length > 0 && (
                    <div className="flex gap-1">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            drawing: true,
                            vertex: cycleVertex(item.points, draft.vertex, -1),
                          })
                        }
                      >
                        Previous
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          setDraft({ ...draft, drawing: true, vertex: cycleVertex(item.points, draft.vertex) })
                        }
                      >
                        {draft.vertex === undefined ? 'Move vertex' : 'Next'}
                      </Button>
                      {draft.vertex !== undefined && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => patch({ points: removeSketchVertex(item.points, draft.vertex) }, true)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                  {draft.vertex !== undefined && <p>Click the new position for vertex {draft.vertex + 1}.</p>}
                </>
              )}
              {draft.drawing && draft.vertex === undefined && item.kind !== 'point' && (
                <p className="text-muted-foreground">
                  {item.points.length >= maxPoints
                    ? 'Vertex limit reached.'
                    : item.kind === 'polygon'
                      ? 'Click at least three corners on the map.'
                      : 'Click at least two points on the map.'}
                </p>
              )}
              {item.kind !== 'track' && (
                <div className="flex gap-2">
                  {item.kind === 'point' ? (
                    item.points.length > 0 && (
                      <Button size="xs" variant="outline" onClick={() => patch({ points: [] }, true)}>
                        Move point
                      </Button>
                    )
                  ) : (
                    <>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!item.points.length}
                        onClick={() => patch({ points: removeSketchVertex(item.points) }, true)}
                      >
                        <Undo2 />
                        Undo vertex
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={draft.drawing && !valid}
                        onClick={() => patch({}, !draft.drawing)}
                      >
                        {draft.drawing ? 'Finish shape' : 'Edit shape'}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
            <label className="block">
              Title
              <input
                aria-label="Title"
                className={field}
                maxLength={120}
                placeholder="Name this place"
                value={item.title ?? ''}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <AppSelect
              triggerAriaLabel="Category"
              value={item.category ?? 'none'}
              options={[{ value: 'none', label: 'Uncategorized' }, ...categories.map((v) => ({ label: v, value: v }))]}
              onValueChange={(v) => patch({ category: categories.find((c) => c === v) })}
            />
            <label className="block">
              Note
              <textarea
                aria-label="Note"
                rows={3}
                className={field}
                maxLength={2000}
                placeholder="What did you observe?"
                value={item.note}
                onChange={(e) => patch({ note: e.target.value })}
              />
            </label>
            <div className="flex gap-2">
              <AppSelect
                triggerAriaLabel="Map colour"
                value={item.color ?? '-'}
                options={[{ value: '-', label: 'Default colour' }, ...palette]}
                onValueChange={(v) => patch({ color: v === '-' ? undefined : v })}
              />
              {item.kind === 'line' && (
                <AppSelect
                  triggerAriaLabel="Line style"
                  value={item.arrow ? 'arrow' : 'line'}
                  options={[
                    { value: 'line', label: 'Line' },
                    { value: 'arrow', label: 'Arrow' },
                  ]}
                  onValueChange={(v) => patch({ arrow: v === 'arrow' || undefined })}
                />
              )}
            </div>
            <AnswerForm
              context={item}
              records={
                item.submission?.form.fields.some((q) => q.type === 'related') ? relatedOptions(notes, item.id) : []
              }
              forms={forms}
              s={item.submission}
              change={(submission) => patch({ submission })}
            />
            {pictures.map((p, i) => (
              <PhotoEditor
                match={webMatch}
                centre={centre ? [centre.lng, centre.lat] : undefined}
                key={String(i) + p.image.slice(-32)}
                polygons={mergeNotes(notes, [item])
                  .filter((n) => n.kind === 'polygon')
                  .map((n) => n.points)}
                photo={p}
                scene={project.scene}
                onLocate={([lng, lat]) => {
                  markPhotoPoint([lng, lat])
                  jump({ lng, lat, z: 16 })
                }}
                update={(next) =>
                  patch(
                    album(
                      'image',
                      pictures.map((v, j) => (i === j ? next : v)),
                    ),
                  )
                }
                remove={() =>
                  patch(
                    album(
                      'image',
                      pictures.filter((_, j) => i !== j),
                    ),
                  )
                }
              />
            ))}
            {!draft.photoFirst && attachPhoto}
            <p className="text-xs text-muted-foreground">
              Save the note, then download your field notes before leaving this map.
            </p>
          </div>
        </SidebarSection>
      ) : (
        <>
          <SidebarSection title="Field file">
            <div className="flex flex-wrap gap-2">
              <FileButton
                label="Open field notes"
                disabled={read.waiting || !!pending}
                accept=".geojson,.json,.gpx,.fit,.tcx,.gpkg,.zip"
                onFiles={(files) => pick(files[0], false)}
              >
                <FolderOpen />
                Open
              </FileButton>
              {notes.length > 0 && (
                <>
                  <Button size="sm" onClick={() => download(notes)}>
                    <Download />
                    Download
                  </Button>
                  <Button size="sm" variant="outline" disabled={packing} onClick={() => void packageNotes()}>
                    {packing ? 'Preparing…' : 'GeoPackage'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadText(gpx(notes), 'Field-notes.gpx', 'application/gpx+xml')}
                  >
                    GPX
                  </Button>
                  <SaveAsButton
                    size="sm"
                    suggestedName={filename}
                    fileType={fileType}
                    content={() => serializeNotes(notes)}
                    onResult={(r) => {
                      if (r.outcome !== 'cancelled') setDirty(false)
                    }}
                  />
                </>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {notes.length
                ? 'GeoJSON includes exact locations, original photos and metadata. GeoPackage opens as editable copies and keeps answers in columns. GPX exports pins and tracks, including polygon outlines. Both omit photos.'
                : 'Open GPX, zipped Shapefiles, WGS84 or BC Albers GeoPackages, field notes, Road Design map notes or simple WGS84 GeoJSON.'}
            </p>
            {dirty && (
              <p role="status" className="mt-2 text-sm font-medium">
                Unsaved changes · Download before leaving.
              </p>
            )}
            {pending && (
              <div className="mt-2 space-y-2 rounded-md border p-3 text-sm">
                <p>
                  Add {pending.length - (matches ?? 0)} new items and replace {matches} matching items with the file
                  versions?
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      commit(mergeNotes(notes, pending))
                      setFrame(noteBounds(pending))
                    }}
                  >
                    Merge file
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open(Atom.Reset)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </SidebarSection>
          {!embedded && <OfflineProject />}
          <FieldSharing />
          <TeamFiles
            notes={notes}
            apply={(next) => {
              commit(next)
              setFrame(noteBounds(next))
            }}
          />
          <SidebarSection title="Visual Quality">
            <ScenePreview
              resource={project.scene}
              onLocate={([lng, lat]) => {
                markPhotoPoint([lng, lat])
                jump({ lng, lat, z: 16 })
              }}
              polygons={notes.filter((n) => n.kind === 'polygon').map((n) => n.points)}
            />
          </SidebarSection>
          <SidebarSection title="Add to map">
            <div className="flex flex-wrap gap-2">
              {(['point', 'line', 'polygon'] as const).map((kind) => {
                const Icon = icons[kind]
                return (
                  <Button
                    key={kind}
                    variant="outline"
                    size="sm"
                    disabled={read.waiting || !!pending}
                    onClick={() => start(kind)}
                  >
                    <Icon />
                    {names[kind]}
                  </Button>
                )
              })}
            </div>
          </SidebarSection>
          {notes.length > 0 && (
            <SidebarSection title={`On this map · ${notes.length}`}>
              <div className="divide-y">
                {notes.map((n) => {
                  const Icon = icons[n.kind]
                  return (
                    <div className="flex items-center gap-1 py-2" key={n.id}>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-left"
                        onClick={() => {
                          setDraft({ item: n, drawing: false })
                          setFrame(noteBounds([n]))
                        }}
                      >
                        <Icon />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{n.title || n.note || names[n.kind]}</span>
                          <span className="block truncate text-xs font-normal text-muted-foreground">
                            {n.caption || describe(n)}
                          </span>
                        </span>
                        {n.image && <Camera />}
                      </Button>
                      <Button
                        size="icon-xs"
                        aria-label={'Download ' + (n.title || names[n.kind])}
                        variant="ghost"
                        onClick={() => download([n])}
                      >
                        <Download />
                      </Button>
                    </div>
                  )
                })}
              </div>
            </SidebarSection>
          )}
        </>
      )}
    </MapSidebarShell>
  )
}
