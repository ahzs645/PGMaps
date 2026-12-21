import { useState, useEffect, useEffectEvent } from 'react'
import { Atom } from 'effect/reactivity'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FileButton } from '@/components/ui/file-button'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { AppSelect } from '@/components/ui/select'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { downloadText } from '@/lib/download'
import { relatedOptions, addForm, formKey, library, saveForm, formError, type FieldForm } from '@/lib/fieldNotes/forms'
import { designForm, type FormDraft } from '@/lib/fieldNotes/designer'
import { readFieldFileAtom } from '@/lib/fieldNotes/readFile'
import { type MapNote, MAX_NOTE_TEXT } from '@/lib/fieldNotes/mapNotes'
import { annotation, toField, mergePlan } from '@/lib/fieldNotes/roadExchange'
import { serializeNotes, type FieldNote } from '@/lib/fieldNotes/notebook'
import { photos, album, maxPhotos } from '@/lib/fieldNotes/markup'
import { PhotoEditor, AnswerForm, field } from './FieldEditors'
import { FormDesigner } from './FormDesigner'

const geo = { extension: '.geojson', mime: 'application/geo+json', description: 'PGMaps field notes' }
const json = { extension: '.json', mime: 'application/json', description: 'PGMaps field form' }
export function PlanFields({ notes, commit }: { notes: MapNote[]; commit: (notes: MapNote[]) => void }) {
  const [open, toggle] = useState(false)
  const [forms, set] = useState<FieldForm[]>([])
  const [key, select] = useState('')
  const [edit, design] = useState<FormDraft>()
  const [item, change] = useState<FieldNote>()
  const [read, load] = useOwnedRun(readFieldFileAtom)
  const result = settledSuccess(read)
  const [error, fail] = useState('')
  const list = library([...forms, ...notes.flatMap((n) => (n.field?.submission ? [n.field.submission.form] : []))])
  const chosen = list.find((f) => formKey(f) === key) ?? list[0]
  const pending = result?.notes
  const matches = pending?.filter((n) => notes.some((row) => row.id === n.id)).length
  function reset() {
    change(undefined)
    fail('')
    load(Atom.Reset)
  }
  function keep(f: FieldForm) {
    set(addForm(forms, f))
    select(formKey(f))
    design(undefined)
    fail('')
  }
  function apply(rows: FieldNote[]) {
    try {
      commit(mergePlan(notes, rows))
      reset()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const applyRead = useEffectEvent(() => {
    if (result?.form) {
      load(Atom.Reset)
      try {
        set(addForm(forms, result.form))
        select(formKey(result.form))
        fail('')
      } catch (e) {
        fail((e as Error).message)
      }
    }
    if (result?.image) {
      const image = result.image
      load(Atom.Reset)
      change((n) => (n ? { ...n, ...album('image', [...photos('image', n), { image }]) } : undefined))
    }
  })
  useEffect(() => {
    applyRead()
  }, [result])
  function get(file: File, form = false, photo = false) {
    fail('')
    load({
      file,
      form,
      photo,
      fieldOnly: !photo && !form,
      decode: (data) => {
        if (!photo) return new TextDecoder().decode(data)
        const bytes = new Uint8Array(data)
        let s = ''
        for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384))
        return btoa(s)
      },
    })
  }
  const filename = formKey(chosen) + '.json'
  const problem = error || failureText(read, 'Could not read this file.')
  const images = item ? photos('image', item) : []
  return (
    <>
      <Button variant="outline" size="xs" onClick={() => toggle(true)}>
        Field forms
      </Button>
      {open && (
        <DialogShell
          title="Field forms and photos"
          subtitle="Exchange map notes only. Changes are applied to this plan when you save a note or merge a file."
          onClose={() => {
            reset()
            toggle(false)
          }}
        >
          <div className="space-y-4 text-sm">
            {problem && (
              <p className="text-danger" role="alert">
                {problem}
              </p>
            )}
            {item ? (
              <>
                <input
                  aria-label="Title"
                  className={field}
                  placeholder="Title"
                  maxLength={120}
                  value={item.title ?? ''}
                  onChange={(e) => change({ ...item, title: e.target.value })}
                />
                <textarea
                  className={field}
                  aria-label="Plan note"
                  value={item.note}
                  maxLength={MAX_NOTE_TEXT}
                  onChange={(e) => change({ ...item, note: e.target.value })}
                />
                <AnswerForm
                  records={relatedOptions(notes.map(annotation), item.id)}
                  context={item}
                  forms={list}
                  s={item.submission}
                  change={(submission) => change({ ...item, submission })}
                />
                {images.map((photo, i) => (
                  <PhotoEditor
                    key={String(i) + photo.image.slice(-32)}
                    polygons={notes.filter((n) => n.kind === 'area').map((n) => n.points)}
                    photo={photo}
                    update={(p) =>
                      change({
                        ...item,
                        ...album(
                          'image',
                          images.map((v, j) => (j === i ? p : v)),
                        ),
                      })
                    }
                    remove={() =>
                      change({
                        ...item,
                        ...album(
                          'image',
                          images.filter((_, j) => i !== j),
                        ),
                      })
                    }
                  />
                ))}
                {images.length < maxPhotos && (
                  <FileButton
                    disabled={read.waiting}
                    label="Add photo"
                    accept="image/jpeg,image/png,image/webp"
                    onFiles={(f) => get(f[0], false, true)}
                  >
                    Add photo
                  </FileButton>
                )}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={read.waiting || !!formError(item.submission)}
                    onClick={() => apply([item])}
                  >
                    Save note
                  </Button>
                  <Button size="sm" variant="outline" onClick={reset}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : (
              <>
                <AppSelect
                  triggerAriaLabel="Blank form"
                  options={list.map((f) => ({ value: formKey(f), label: f.title + ' · v' + f.version }))}
                  value={formKey(chosen)}
                  onValueChange={select}
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => design(designForm())}>
                    New form
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => design(designForm(chosen))}>
                    Revise
                  </Button>
                  <FileButton label="Open form JSON" accept=".json" onFiles={(f) => get(f[0], true)}>
                    Load JSON
                  </FileButton>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadText(saveForm(chosen), filename, json.mime)}
                  >
                    Download form
                  </Button>
                  <SaveAsButton size="sm" suggestedName={filename} fileType={json} content={() => saveForm(chosen)} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Download blank templates to keep them. Completed forms and original photos are included with the
                  project and field file.
                </p>
                {edit && <FormDesigner initial={edit} save={keep} close={() => design(undefined)} />}
                <div className="flex flex-wrap gap-2">
                  <FileButton label="Import field notes" accept=".geojson" onFiles={(f) => get(f[0])}>
                    Import field notes
                  </FileButton>
                  {!!notes.length && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          try {
                            downloadText(serializeNotes(toField(notes)), 'Plan-notes.geojson', geo.mime)
                          } catch (e) {
                            fail((e as Error).message)
                          }
                        }}
                      >
                        Download notes
                      </Button>
                      <SaveAsButton
                        size="sm"
                        suggestedName="Plan-notes.geojson"
                        fileType={geo}
                        content={() => serializeNotes(toField(notes))}
                      />
                    </>
                  )}
                </div>
                {pending && (
                  <div className="space-y-2 rounded-md bg-muted p-3">
                    <p>
                      Add {pending.length - (matches ?? 0)} notes and replace {matches} matches including photos?
                    </p>
                    <Button size="sm" onClick={() => apply(pending)}>
                      Merge notes
                    </Button>
                    <Button size="sm" variant="ghost" onClick={reset}>
                      Cancel
                    </Button>
                  </div>
                )}
                {!notes.length && <p>Draw a map note or import a PGMaps Field GeoJSON to attach a form.</p>}
                {notes.map((n) => (
                  <div className="flex items-center justify-between gap-3" key={n.id}>
                    <span className="truncate">
                      {n.field?.title || n.text || n.kind} · {n.field?.submission?.form.title || 'No form'}
                    </span>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        reset()
                        change(annotation(n))
                      }}
                    >
                      Edit note
                    </Button>
                  </div>
                ))}
              </>
            )}
          </div>
        </DialogShell>
      )}
    </>
  )
}
