import { useState } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { File } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import { readRevisions, writeRevision, revisionTitle, incomingCopies, type History } from '@/lib/fieldNotes/revisions'
import { maxFile, largeFile } from '@/lib/fieldNotes/notebook'
import type { AppState } from '../storage/state'
import { writeExport } from '../storage/expoStorage'
import { entries } from './notes'
import { collectNotes, installNotes } from './exchange'
import { Choice } from './Fields'
type Props = {
  state: AppState
  update: (edit: (s: AppState) => AppState) => Promise<void>
  busy: boolean
  run: (work: () => Promise<void>) => Promise<void>
}
export function TeamFiles({ state, update, busy, run }: Props) {
  const [expanded, toggle] = useState(false)
  const [history, set] = useState<History>([])
  const [incoming, preview] = useState<History>()
  const [index, pick] = useState('0')
  const list = incoming ?? history
  const revision = list[Number(index)] ?? list[0]
  const current = entries(state)
  const matches = revision?.notes.filter((n) => current.has(n.id)).length
  async function open() {
    const f = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
    if (f.canceled) return
    const file = new File(f.assets[0].uri)
    if (file.size > maxFile) throw Error(largeFile)
    preview(readRevisions(await file.text()))
    pick('0')
  }
  async function save() {
    const data = writeRevision(await collectNotes(state), history, new Date().toISOString())
    const uri = await writeExport('Field-team-v' + (history.length + 1) + '-' + Date.now() + '.json', data)
    await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Save or share team history' })
    set(readRevisions(data))
    pick('0')
  }
  function merge(copy: boolean) {
    void run(async () => {
      const notes = copy ? incomingCopies(revision.notes, current.keys(), randomUUID) : revision.notes
      if (await installNotes(notes, state, update)) {
        set(list)
        preview(undefined)
        Alert.alert('Revision added', notes.length + ' field notes.')
      }
    })
  }
  return (
    <FieldGroup.Section>
      <ListItem onPress={() => toggle(!expanded)}>{expanded ? 'Hide team revisions' : 'Team revisions'}</ListItem>
      {expanded ? (
        <>
          <Text>
            Manual file sync. Old versions can include deleted photos and locations. Save a copy before leaving the
            session.
          </Text>
          <ListItem onPress={busy ? undefined : () => void run(open)}>Open team history…</ListItem>
          {!incoming && current.size > 0 ? (
            <ListItem
              onPress={
                busy
                  ? undefined
                  : () =>
                      Alert.alert(
                        'Share all revisions?',
                        'Includes all local notes, exact locations, original photos and previous revisions.',
                        [{ text: 'Cancel' }, { text: 'Continue', onPress: () => void run(save) }],
                      )
              }
            >
              {'Save or share v' + (history.length + 1) + '…'}
            </ListItem>
          ) : null}
          {revision ? (
            <>
              <Choice
                label="Team revision"
                options={list.map((r, i) => ({ label: revisionTitle(r, i, list.length), value: String(i) }))}
                value={index}
                change={pick}
              />
              <Text>{revision.notes.length - matches + ' new items · ' + matches + ' matching IDs'}</Text>
              <ListItem onPress={busy ? undefined : () => merge(false)}>Merge revision…</ListItem>
              {matches ? <ListItem onPress={busy ? undefined : () => merge(true)}>Keep both copies…</ListItem> : null}
              <ListItem
                onPress={() => {
                  if (incoming) preview(undefined)
                  else set([])
                  pick('0')
                }}
              >
                {incoming ? 'Cancel' : 'Detach history'}
              </ListItem>
            </>
          ) : null}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}
