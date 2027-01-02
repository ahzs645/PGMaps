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
import { thumbnail } from './local'
import type { Supplements } from './layerModel'
import { importNotesAtom, readLocalAtom } from './state/web'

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
  extra?: Supplements
  book: ReturnType<typeof loadBook>
  setBook: (value: ReturnType<typeof loadBook>) => void
  district: string
  selected?: RecordRow
  choose: (row?: RecordRow) => void
}

export function Notebook({ atlas, extra, book, setBook, district, selected, choose }: Props) {
  const { notes } = book
  const [editing, setEditing] = useState<Note | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState('')
  const read = useAtomSet(readLocalAtom, { mode: 'promise' })
  const open = useAtomSet(importNotesAtom, { mode: 'promise' })
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : 'Could not read or save these notes.')
  function commit(next: Note[], current?: Note) {
    if (book.raw === undefined || localStorage.getItem(notebookKey) !== book.raw)
      throw Error('The notebook changed or is unreadable. Reload this page before saving.')
    const raw = JSON.stringify({ version: 1, notes: next })
    if (new Blob([raw]).size > 4_900_000)
      throw Error('Notebook full. Export a backup and remove older photos before saving.')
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
          Notes and photos stay on this device. You can also show them in Layers. Backups include photos and
          coordinates.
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
                  time: new Date().toTimeString().slice(0, 5),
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
                        finding: editing.finding ?? 'Unverified',
                        time: data.get('time') || undefined,
                        sign: editing.sign || undefined,
                        photo: editing.photo,
                        fromKm: data.get('fromKm') ? Number(data.get('fromKm')) : undefined,
                        toKm: data.get('toKm') ? Number(data.get('toKm')) : undefined,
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
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Local time" htmlFor="rr-time">
                <input className={FORM_INPUT_CLASS} type="time" name="time" id="rr-time" defaultValue={editing.time} />
              </FormField>
              <SelectField
                label="Field finding"
                value={editing.finding ?? 'Unverified'}
                onChange={(e) => setEditing({ ...editing, finding: e.target.value as Note['finding'] })}
              >
                {[
                  'Unverified',
                  'Matches map',
                  'Different channel',
                  'Missing sign',
                  'Gate or closure',
                  'Deactivated',
                  'Overgrown',
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </SelectField>
              {(['fromKm', 'toKm'] as const).map((name, i) => (
                <FormField key={name} label={i ? 'End km' : 'Start km'} htmlFor={'rr-' + name}>
                  <input
                    className={FORM_INPUT_CLASS}
                    name={name}
                    type="number"
                    id={'rr-' + name}
                    step="any"
                    min="0"
                    max="9999"
                    defaultValue={editing[name]}
                  />
                </FormField>
              ))}
            </div>
            <SelectField
              label="Radio sign or PofBC reference"
              value={editing.sign ?? ''}
              onChange={(e) => setEditing({ ...editing, sign: e.target.value })}
            >
              <option value="">No sign recorded</option>
              <option value="other">Other radio sign</option>
              {extra?.references.signs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.road} · {s.panel}
                </option>
              ))}
            </SelectField>
            {editing.photo ? (
              <>
                <img className="max-h-48 rounded" src={editing.photo} alt="Saved observation" />
                <TextButton onClick={() => setEditing({ ...editing, photo: undefined })}>Remove photo</TextButton>
              </>
            ) : (
              <FileDropField
                label="Optional photograph"
                filesLabel="Attach photo"
                dropHint="JPEG or PNG up to 12 MB"
                multiple={false}
                accept="image/png,image/jpeg"
                disabled={busy}
                onError={failed}
                onFiles={async (picked) => {
                  const file = picked[0]?.file
                  if (!file || file.size > 12000000) return failed(Error('Choose one photo up to 12 MB.'))
                  setBusy(true)
                  try {
                    const photo = await thumbnail(await read(file))
                    setEditing((previous) => (previous?.id === editing.id ? { ...previous, photo } : previous))
                    setError('')
                  } catch (err) {
                    failed(err)
                  } finally {
                    setBusy(false)
                  }
                }}
              />
            )}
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
              <Button type="submit" size="sm" disabled={busy}>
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
                <p>
                  {[
                    n.time,
                    n.finding,
                    n.fromKm != null ? 'Km ' + n.fromKm + (n.toKm != null ? '–' + n.toKm : '') : '',
                    n.sign,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {n.photo && <img className="max-h-60 rounded" src={n.photo} alt={n.name + ' field photo'} />}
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
