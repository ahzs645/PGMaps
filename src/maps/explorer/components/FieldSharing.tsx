import { useEffectEvent, useEffect, useState } from 'react'
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { Button } from '@/components/ui/button'
import { AppSelect } from '@/components/ui/select'
import { FileButton } from '@/components/ui/file-button'
import { SidebarSection } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { addForm, formKey, library, saveForm, toRows, type FieldForm } from '@/lib/fieldNotes/forms'
import { fieldLink, readFieldLink, previewShare, type FieldShare } from '@/lib/fieldNotes/links'
import { mergeNotes } from '@/lib/fieldNotes/notebook'
import {
  readFieldFileAtom,
  formsAtom,
  cameraAtom,
  jumpAtom,
  frameAtom,
  notebookAtom,
  unsavedAtom,
} from '../state/fieldNotes'
import { designForm, type FormDraft } from '@/lib/fieldNotes/designer'
import { formFromQgisQml } from '@/lib/fieldNotes/qgisForm'
import { FormDesigner } from '@/components/field-notes/FormDesigner'
import { field } from '@/components/field-notes/FieldEditors'

export function FieldSharing() {
  const notes = useAtomValue(notebookAtom),
    setNotes = useAtomSet(notebookAtom)
  const setDirty = useAtomSet(unsavedAtom)
  const forms = useAtomValue(formsAtom),
    save = useAtomSet(formsAtom)
  const camera = useAtomValue(cameraAtom),
    jump = useAtomSet(jumpAtom),
    frame = useAtomSet(frameAtom)
  const [open, toggle] = useState(false)
  const [key, select] = useState('')
  const all = library(forms)
  const selected = all.find((f) => formKey(f) === key) ?? all[0]
  const [edit, design] = useState<FormDraft>()
  const [error, fail] = useState('')
  const [read, load] = useOwnedRun(readFieldFileAtom)
  const result = settledSuccess(read)
  const [which, choose] = useState('view')
  const [outgoing, preview] = useState<{ value: FieldShare; incoming: boolean; url?: string }>()
  const pending: typeof outgoing = result?.form ? { value: { form: result.form }, incoming: true } : outgoing
  function clear() {
    load(Atom.Reset)
    preview(undefined)
  }
  const [paste, setPaste] = useState('')
  const [copied, confirmCopy] = useState(false)
  const [message, notify] = useState('')
  function attempt(run: () => void) {
    try {
      load(Atom.Reset)
      fail('')
      notify('')
      confirmCopy(false)
      run()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  function phoneHref(value: FieldShare) {
    try {
      return 'pgmaps-field://field' + fieldLink(value).split('/explorer')[1]
    } catch {
      return undefined
    }
  }
  function receive(value: string) {
    attempt(() => preview({ value: readFieldLink(value, () => crypto.randomUUID()), incoming: true }))
  }
  const receiveHash = useEffectEvent(receive)
  useEffect(() => {
    const handle = () => {
      if (!location.hash.startsWith('#field=')) return
      receiveHash(location.hash)
      history.replaceState(history.state, '', location.pathname + location.search)
    }
    handle()
    window.addEventListener('hashchange', handle)
    return () => window.removeEventListener('hashchange', handle)
  }, [])
  function show(value: FieldShare) {
    attempt(() => preview({ value, url: fieldLink(value), incoming: false }))
  }
  function keep(form: FieldForm) {
    save(addForm(forms, form))
    select(formKey(form))
    toggle(true)
    design(undefined)
    notify(form.title + ' is available in this session. Download its JSON to keep a copy.')
  }
  function accept(data: FieldShare) {
    attempt(() => {
      if (data.form) keep(data.form)
      else {
        if (data.notes.length) {
          setNotes(mergeNotes(notes, data.notes))
          setDirty(true)
        }
        frame(null)
        jump(data.camera)
      }
      clear()
      setPaste('')
    })
  }
  /** A QField or Mergin Maps attribute form opened in the designer, to check before keeping it. */
  async function openQgisForm(file: File) {
    const text = await file.text()
    attempt(() => {
      const name = file.name.replace(/\.qml$/i, '')
      const id =
        name
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^[^a-z]+/, '')
          .slice(0, 40) || 'qgis_form'
      const { form, notes } = formFromQgisQml(text, {
        id,
        title: name.replace(/[_|]+/g, ' ').trim().slice(0, 100) || id,
      })
      toggle(true)
      design({ title: form.title, id: form.id, version: '1', rows: toRows(form) })
      notify(['Check the questions read from ' + file.name + ', then save.', ...notes].join(' '))
    })
  }
  const problem = error || failureText(read, 'Check the form JSON file.')
  return (
    <SidebarSection title="Share and reuse">
      <div className="space-y-2 text-sm">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <AppSelect
              triggerAriaLabel="Include in map link"
              value={which}
              options={[
                { value: 'view', label: 'View only' },
                ...(notes.length
                  ? [
                      { value: 'all', label: 'View + all (' + notes.length + ')' },
                      ...notes.map((n, i) => ({ value: 'id:' + n.id, label: n.title || n.kind + ' ' + (i + 1) })),
                    ]
                  : []),
              ]}
              onValueChange={choose}
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!camera}
            onClick={() =>
              camera && show({ camera, notes: which === 'all' ? notes : notes.filter((n) => 'id:' + n.id === which) })
            }
          >
            Create link
          </Button>
        </div>
        <div className="flex gap-2">
          <input
            aria-label="Field link"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder="Paste a field link"
            className={field}
          />
          <Button size="sm" variant="outline" disabled={!paste} onClick={() => receive(paste)}>
            Preview
          </Button>
        </div>
        {pending && (
          <div className="space-y-2 rounded-md bg-muted p-3">
            <p className="font-medium">
              {pending.incoming ? 'Open shared copy?' : 'Anyone with this link can read it.'}
            </p>
            <p className="whitespace-pre-line break-words text-xs">{previewShare(pending.value)}</p>
            {pending.url && (
              <input
                readOnly
                aria-label="Share URL"
                className={field}
                value={pending.url}
                onFocus={(e) => e.target.select()}
              />
            )}
            <div className="flex flex-wrap gap-2">
              {pending.incoming ? (
                <Button size="sm" onClick={() => accept(pending.value)}>
                  {pending.value.form ? 'Add form' : 'Open map'}
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => {
                    if (!navigator.clipboard) return fail('Select and copy the URL above.')
                    void navigator.clipboard.writeText(pending.url!).then(
                      () => confirmCopy(true),
                      () => fail('Select and copy the URL above.'),
                    )
                  }}
                >
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={clear}>
                Close
              </Button>
            </div>
            {phoneHref(pending.value) && (
              <a className="text-primary underline" href={phoneHref(pending.value)}>
                Open in PGMaps Field
              </a>
            )}
          </div>
        )}
        {problem && (
          <p role="alert" className="text-danger">
            {problem}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <Button size="sm" variant="outline" onClick={() => toggle(!open)}>
          {open ? 'Hide forms' : 'Manage forms'}
        </Button>
        {open && (
          <div className="space-y-2">
            <AppSelect
              triggerAriaLabel="Form template"
              value={formKey(selected)}
              options={all.map((f) => ({ label: f.title + ' · v' + f.version, value: formKey(f) }))}
              onValueChange={select}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="xs" onClick={() => design(designForm())}>
                New form
              </Button>
              <Button size="xs" variant="outline" onClick={() => design(designForm(selected))}>
                Revise
              </Button>
              <Button size="xs" variant="outline" onClick={() => show({ form: selected })}>
                Form link
              </Button>
              <Button
                size="xs"
                variant="outline"
                onClick={() => downloadText(saveForm(selected), formKey(selected) + '.json', 'application/json')}
              >
                Save JSON
              </Button>
              <FileButton
                size="xs"
                label="Open form JSON"
                accept=".json"
                onFiles={(files) =>
                  load({ file: files[0], photo: false, form: true, decode: (b) => new TextDecoder().decode(b) })
                }
              >
                Load JSON
              </FileButton>
              <FileButton
                size="xs"
                label="Open a QGIS form (.qml)"
                accept=".qml"
                onFiles={(files) => files[0] && void openQgisForm(files[0])}
              >
                Load QGIS form
              </FileButton>
            </div>
            {edit && <FormDesigner initial={edit} close={() => design(undefined)} save={keep} />}
          </div>
        )}
      </div>
    </SidebarSection>
  )
}
