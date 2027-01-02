import { useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { Download, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileDropField } from '@/components/ui/file-drop-field'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { localDayOf } from '@/lib/localDay'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { asRow, mergeNotes, notebookKey, readNotes, type Atlas, type Note, type RecordRow } from './model'
import { importNotesAtom } from './state/web'

export function loadBook(atlas: Atlas) {
  try {
    const raw = localStorage.getItem(notebookKey)
    return { notes: raw === null ? [] : readNotes(JSON.parse(raw), atlas), raw }
  } catch {
    return { notes: [], raw: undefined }
  }
}
type Props = {
  atlas: Atlas
  book: ReturnType<typeof loadBook>
  setBook: (value: ReturnType<typeof loadBook>) => void
  district: string
  selected?: RecordRow
  choose: (row?: RecordRow) => void
}

export function Notebook({ atlas, book, setBook, district, selected, choose }: Props) {
  const { notes } = book
  const [editing, setEditing] = useState<Note | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState('')
  const open = useAtomSet(importNotesAtom, { mode: 'promise' })
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : 'Could not read or save these notes.')
  function commit(next: Note[], current?: Note) {
    if (book.raw === undefined || localStorage.getItem(notebookKey) !== book.raw)
      throw Error('The notebook changed or is unreadable. Reload this page before saving.')
    const raw = JSON.stringify({ version: 1, notes: next })
    localStorage.setItem(notebookKey, raw)
    keepStoragePersistent()
    setBook({ notes: next, raw })
    setError('')
    setEditing(null)
    setDeleting('')
    choose(current ? asRow(current) : undefined)
  }
  return (
    <>
      <SidebarSection title="My observations" subtitle={notes.length + ' saved in this browser'} className="space-y-3">
        <p>
          These unverified notes stay on this device and appear only on this tab. Export a backup to keep or transfer
          them. Published records stay separate.
        </p>
        {book.raw === undefined && (
          <InlineAlert tone="warning">
            The saved notebook could not be read. Writes are disabled to protect existing notes.
          </InlineAlert>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {!editing ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || book.raw === undefined}
              onClick={() =>
                setEditing({
                  id: 'note-' + crypto.randomUUID(),
                  district,
                  name: '',
                  channel: '',
                  date: localDayOf(),
                  note: '',
                })
              }
            >
              <Plus />
              Add observation
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!notes.length}
              onClick={() =>
                downloadText(
                  JSON.stringify({ version: 1, notes }, null, 2),
                  'road-radio-notes.json',
                  'application/json',
                )
              }
            >
              <Download />
              Export notes
            </Button>
          </div>
        ) : (
          <form
            className="space-y-3"
            key={editing.id}
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const longitude = String(data.get('longitude')).trim()
              const latitude = String(data.get('latitude')).trim()
              try {
                if (!!longitude !== !!latitude) throw Error('Enter both coordinates or leave both blank.')
                const [entry] = readNotes(
                  {
                    version: 1,
                    notes: [
                      {
                        id: editing.id,
                        name: data.get('road'),
                        date: data.get('day'),
                        note: data.get('note'),
                        district: editing.district,
                        channel: editing.channel,
                        ...(longitude ? { point: [Number(longitude), Number(latitude)] } : {}),
                      },
                    ],
                  },
                  atlas,
                )
                commit(
                  mergeNotes(
                    notes.filter((n) => n.id !== entry.id),
                    [entry],
                  ),
                  entry,
                )
              } catch (err) {
                failed(err)
              }
            }}
          >
            <FormField label="Road or location" htmlFor="radio-road">
              <input
                id="radio-road"
                name="road"
                className={FORM_INPUT_CLASS}
                defaultValue={editing.name}
                required
                maxLength={160}
              />
            </FormField>
            <SelectField
              label="Observed district"
              value={editing.district}
              onChange={(e) => setEditing({ ...editing, district: e.target.value })}
            >
              <option value="">Choose district</option>
              {atlas.data.districts.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name}
                </option>
              ))}
            </SelectField>
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Observed channel"
                value={editing.channel}
                onChange={(e) => setEditing({ ...editing, channel: e.target.value })}
              >
                <option value="">Choose RR</option>
                {atlas.data.channels
                  .filter((c) => c.code.startsWith('RR'))
                  .map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
              </SelectField>
              <FormField label="Date observed" htmlFor="radio-date">
                <input
                  id="radio-date"
                  type="date"
                  name="day"
                  required
                  max={localDayOf()}
                  defaultValue={editing.date}
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
            </div>
            <FormField label="Source or sign details" htmlFor="radio-note">
              <textarea
                id="radio-note"
                className={FORM_INPUT_CLASS}
                name="note"
                defaultValue={editing.note}
                maxLength={500}
                required
                rows={3}
              />
            </FormField>
            <p>Optional map point in decimal degrees. Use the location of your observation.</p>
            <div className="grid grid-cols-2 gap-2">
              {['Longitude', 'Latitude'].map((name, i) => (
                <FormField key={name} label={name} htmlFor={'radio-' + i}>
                  <input
                    className={FORM_INPUT_CLASS}
                    type="number"
                    step="any"
                    id={'radio-' + i}
                    name={name.toLowerCase()}
                    defaultValue={editing.point?.[i]}
                    placeholder={i ? '53.917' : '-122.750'}
                  />
                </FormField>
              ))}
            </div>
            <div className="flex gap-3">
              <Button type="submit" size="sm">
                Save observation
              </Button>
              <TextButton
                onClick={() => {
                  setEditing(null)
                  setError('')
                }}
              >
                Cancel
              </TextButton>
            </div>
          </form>
        )}
        {!editing && (
          <FileDropField
            label="Import notebook"
            filesLabel="Import notes"
            dropHint="or drop a notebook JSON"
            accept=".json"
            disabled={busy || book.raw === undefined}
            multiple={false}
            onError={failed}
            onFiles={async (picked) => {
              const file = picked[0]?.file
              if (picked.length !== 1 || !file?.name.toLowerCase().endsWith('.json') || file.size > 5_000_000) {
                setError('Choose one notebook JSON under 5 MB.')
                return
              }
              setBusy(true)
              try {
                const more = await open({ file, atlas })
                commit(mergeNotes(notes, more), more[0])
              } catch (err) {
                failed(err)
              } finally {
                setBusy(false)
              }
            }}
          />
        )}
      </SidebarSection>
      {notes
        .slice()
        .reverse()
        .map((n) => (
          <div key={n.id} className="border-b">
            <ResultRow
              title={n.name}
              subtitle={n.date + ' · ' + atlas.districts.get(n.district)?.name}
              trailing={n.channel}
              meta={n.point ? 'Personal observation' : 'No point supplied'}
              selected={selected?.id === n.id}
              onClick={() => choose(asRow(n))}
            />
            {n.id === selected?.id && (
              <div className="space-y-2 px-4 pb-3">
                <p className="break-words">{n.note}</p>
                {n.point && <p>{n.point.join(', ')}</p>}
                {!editing && !busy && (
                  <div className="flex gap-4">
                    <TextButton
                      onClick={() => {
                        setEditing(n)
                        setDeleting('')
                      }}
                    >
                      Edit note
                    </TextButton>
                    <TextButton
                      tone="danger"
                      onClick={() => {
                        if (deleting !== n.id) setDeleting(n.id)
                        else
                          try {
                            commit(notes.filter((x) => x.id !== n.id))
                          } catch (err) {
                            failed(err)
                          }
                      }}
                    >
                      {deleting === n.id ? 'Confirm remove' : 'Remove'}
                    </TextButton>
                    {deleting === n.id && <TextButton onClick={() => setDeleting('')}>Cancel</TextButton>}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
    </>
  )
}
