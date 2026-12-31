import { Alert } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { pickDocument } from '../../native/documents'
import { File } from 'expo-file-system'
import { addForm, readForm, type FieldForm } from '@/lib/fieldNotes/forms'
import { readFieldLink, previewShare, type FieldShare } from '@/lib/fieldNotes/links'
import type { MapCamera } from '@/lib/mapApps/links'
import type { Incoming } from '../../navigation/inbox'
import type { AppState } from '../../storage/state'
import { applyNotes } from '../../field/notes'

type Update = (edit: (s: AppState) => AppState) => Promise<void>

export async function pickIncoming(kind: 'notes' | 'form'): Promise<Incoming | undefined> {
  const picked = await pickDocument(kind)
  if (!picked) return
  const { uri, name } = picked
  return { kind, url: uri, name }
}

export async function storeForm(form: FieldForm, update: Update) {
  await update((s) => ({ ...s, forms: addForm(s.forms ?? [], form) }))
  await new Promise<void>((resolve) =>
    Alert.alert('Form available', form.title + ' · v' + form.version + ' is ready to use on a point, line or area.', [
      { text: 'OK', onPress: () => resolve() },
    ]),
  )
}

export async function reviewField(
  item: Extract<Incoming, { kind: 'form' | 'field' }>,
  update: Update,
  show: (view: MapCamera) => void,
) {
  let data: FieldShare
  if (item.kind === 'form') {
    const file = new File(item.url)
    if (file.size > 500000) throw Error('This form is too large.')
    data = { form: readForm(await file.text()) }
  } else {
    data = readFieldLink(item.url, randomUUID)
  }
  const approved = await new Promise<boolean>((resolve) =>
    Alert.alert(
      data.form ? 'Add blank form?' : 'Open shared map?',
      previewShare(data),
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: data.form ? 'Add form' : 'Open map', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )
  if (!approved) return
  if (data.form) return storeForm(data.form, update)
  const { notes, camera } = data
  if (notes.length) await update((s) => applyNotes(s, notes, new Map()))
  show(camera)
}
