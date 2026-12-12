import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useEffect, useState } from 'react'
import { Alert, Linking, Share } from 'react-native'
import { randomUUID } from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { writeExport } from '../storage/expoStorage'
import { addForm, formKey, library, readForm, saveForm, sheetHelp, type FieldForm } from '@/lib/fieldNotes/forms'
import { fieldLink, readFieldLink, previewShare, type FieldShare } from '@/lib/fieldNotes/links'
import type { MapCamera } from '@/lib/mapApps/links'
import { entries, applyNotes } from './notes'
import { QuestionBuilder } from './QuestionBuilder'
import { designForm, buildForm, type FormDraft } from '@/lib/fieldNotes/designer'
import { Choice, Input } from './Fields'
import type { AppState } from '../storage/state'
type Update = (edit: (s: AppState) => AppState) => Promise<void>
function problem(e: unknown) {
  Alert.alert('Field sharing', String(e instanceof Error ? e.message : e))
}
async function store(form: FieldForm, update: Update) {
  await update((s) => ({ ...s, forms: addForm(s.forms ?? [], form) }))
  Alert.alert('Form available', form.title + ' · v' + form.version + ' is ready to use on a point, line or area.')
}
function review(link: string, update: Update, show: (view: MapCamera) => void) {
  try {
    const data = readFieldLink(link, randomUUID)
    Alert.alert(data.form ? 'Add blank form?' : 'Open shared map?', previewShare(data), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: data.form ? 'Add form' : 'Open map',
        onPress: () => {
          void (async () => {
            if (data.form) return store(data.form, update)
            if (data.notes.length) await update((s) => applyNotes(s, data.notes, new Map()))
            show(data.camera)
          })().catch(problem)
        },
      },
    ])
  } catch (e) {
    problem(e)
  }
}
export function useIncomingFieldLink(ready: boolean, update: Update, show: (c: MapCamera) => void) {
  const [incoming, set] = useState('')
  useEffect(() => {
    let active = true
    const receive = (v: string | null | undefined) => {
      if (active && v && /^pgmaps-field(?:-preview|-dev)?:\/\/field#field=/.test(v)) set(v)
    }
    const sub = Linking.addEventListener('url', (e) => receive(e.url))
    void Linking.getInitialURL()
      .then(receive)
      .catch(() => {})
    return () => {
      active = false
      sub.remove()
    }
  }, [])
  useEffect(() => {
    if (!ready || !incoming) return
    set('')
    review(incoming, update, show)
  }, [ready, incoming, show, update])
}
function share(data: FieldShare) {
  try {
    const message = fieldLink(data)
    Alert.alert('Anyone with the link can read it', previewShare(data), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Share link', onPress: () => void Share.share({ message }).catch(problem) },
    ])
  } catch (e) {
    problem(e)
  }
}
export function shareMap(state: AppState, camera: MapCamera, which?: string) {
  const notes = Array.from(entries(state).values(), (v) => v.note)
  share({ camera, notes: which === '*' ? notes : notes.filter((n) => n.id === which) })
}
async function pick(update: Update) {
  const file = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
  if (file.canceled) return
  const input = new File(file.assets[0].uri)
  if (input.size > 500000) throw Error('This form is too large.')
  const form = readForm(await input.text())
  Alert.alert('Add form?', previewShare({ form }), [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Add form', onPress: () => void store(form, update).catch(problem) },
  ])
}
async function send(form: FieldForm) {
  const uri = await writeExport(form.id + '-v' + form.version + '.json', saveForm(form))
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Save or send form' })
}
export function FieldLibrary({
  forms,
  update,
  show,
}: {
  forms: FieldForm[]
  update: Update
  show: (c: MapCamera) => void
}) {
  const [expanded, toggle] = useState(false)
  const [key, select] = useState('')
  const [url, paste] = useState('')
  const [raw, mode] = useState(false)
  const [edit, set] = useState<FormDraft>()
  const all = library(forms)
  const selected = all.find((f) => formKey(f) === key) ?? all[0]
  function save() {
    if (!edit) return
    try {
      const form = buildForm(edit)
      void store(form, update)
        .then(() => {
          select(formKey(form))
          set(undefined)
        })
        .catch(problem)
    } catch (e) {
      problem(e)
    }
  }
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="field-library" onPress={() => toggle(!expanded)}>
          {expanded ? 'Hide forms and links' : 'Forms and links'}
        </ListItem>
        {expanded ? (
          <>
            <Input label="Paste a field link" id="paste-field-link" initial={url} change={paste} max={8192} />
            <ListItem onPress={url ? () => review(url, update, show) : undefined}>Preview link</ListItem>
          </>
        ) : null}
      </FieldGroup.Section>
      {expanded && !edit ? (
        <FieldGroup.Section title="Blank forms">
          <Choice
            label="Form template"
            options={all.map((f) => ({ label: f.title + ' · v' + f.version, value: formKey(f) }))}
            value={formKey(selected)}
            change={select}
          />
          <ListItem onPress={() => share({ form: selected })}>Share form link</ListItem>
          <ListItem onPress={() => void send(selected).catch(problem)}>Save or share JSON…</ListItem>
          <ListItem onPress={() => void pick(update).catch(problem)}>Open form JSON…</ListItem>
          <ListItem testID="create-form" onPress={() => set(designForm())}>
            New form
          </ListItem>
          <ListItem onPress={() => set(designForm(selected))}>Create revised version</ListItem>
        </FieldGroup.Section>
      ) : null}
      {expanded && edit ? (
        <FieldGroup.Section title="Define a form">
          <Input label="Form title" initial={edit.title} change={(title) => set({ ...edit, title })} max={100} />
          <Input label="Lowercase form ID" initial={edit.id} change={(id) => set({ ...edit, id })} max={40} />
          <Input label="Version" initial={edit.version} change={(version) => set({ ...edit, version })} max={8} />
          <ListItem
            onPress={() => {
              if (raw)
                try {
                  buildForm({ ...edit, title: 'Check', id: 'check', version: '1' })
                } catch (e) {
                  problem(e)
                  return
                }
              mode(!raw)
            }}
          >
            {raw ? 'Edit questions' : 'Edit as text'}
          </ListItem>
          {!raw ? (
            <QuestionBuilder draft={edit} set={set} />
          ) : (
            <>
              <Text>{sheetHelp}</Text>
              <Input
                label="Questions"
                initial={edit.rows}
                change={(rows) => set({ ...edit, rows })}
                max={500000}
                lines={8}
              />
            </>
          )}
          <ListItem onPress={save}>Save on device</ListItem>
          <ListItem onPress={() => set(undefined)}>Cancel</ListItem>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
