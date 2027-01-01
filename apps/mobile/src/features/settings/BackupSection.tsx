import { useEffect, useRef, useState } from 'react'
import { Alert, Share } from 'react-native'
import * as Sharing from 'expo-sharing'
import { File } from 'expo-file-system'
import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { readBackupCode } from '@/lib/backup/format'
import { haptic } from '../../components/haptics'
import { ROW_ICONS, RowIcon } from '../../components/native/RowIcon'
import { Supporting } from '../../components/native/Supporting'
import { pickDocument, releaseDocument } from '../../native/documents'
import { sizeLabel } from '../../offline/area'
import type { MadeBackup, Restored } from '../../storage/backup'
import type { AppState } from '../../storage/state'

const count = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

function describe(r: Restored) {
  const parts = [
    r.items && count(r.items, 'library item'),
    r.notes && count(r.notes, 'note or track', 'notes and tracks'),
    r.photos && count(r.photos, 'photo'),
    r.packs && count(r.packs, 'field pack'),
    r.forms && count(r.forms, 'form'),
    r.favourites && count(r.favourites, 'favourite'),
    r.plan === 'restored' && 'the trip plan',
  ].filter(Boolean)
  return (
    (parts.length ? 'Added ' + parts.join(', ') + '.' : 'Everything in it was already here.') +
    (r.plan === 'kept' ? ' This phone already had a trip plan, so the one in the backup was not used.' : '')
  )
}

/** An encrypted copy of what a person made here, to keep wherever they like; and putting one back. */
export function BackupSection({
  state,
  update,
}: {
  state: AppState
  update: (edit: (s: AppState) => AppState) => Promise<void>
}) {
  const [status, progress] = useState('')
  const [made, setMade] = useState<MadeBackup>()
  const [picked, pick] = useState<{ uri: string; name: string }>()
  const typed = useNativeState('')
  const [code, setCode] = useState('')
  const working = useRef(false)
  const last = useRef<string | undefined>(undefined)
  useEffect(() => () => release(last.current), [])

  async function run(title: string, work: () => Promise<void>) {
    if (working.current) return
    working.current = true
    try {
      await work()
    } catch (e) {
      haptic.refused()
      Alert.alert(title, (e as Error).message)
    } finally {
      working.current = false
      progress('')
    }
  }
  const create = () =>
    run('Could not back up', async () => {
      const { makeBackup } = await import('../../storage/backup')
      const next = await makeBackup(state, progress)
      last.current = next.uri
      setMade(next)
    })
  const choose = () =>
    run('Could not open the backup', async () => {
      const asset = await pickDocument('history')
      if (!asset) return
      typed.set('')
      setCode('')
      pick({ uri: asset.uri, name: asset.name })
    })
  function cancel() {
    if (picked) releaseDocument(picked.uri)
    pick(undefined)
  }
  const restore = () =>
    run('Could not restore', async () => {
      if (!picked) return
      const { restoreBackup } = await import('../../storage/backup')
      const result = await restoreBackup(new File(picked.uri), code, update, progress)
      haptic.done()
      cancel()
      Alert.alert('Backup restored', describe(result))
    })

  if (status)
    return (
      <FieldGroup.Section title="Backup">
        <Text>{status}</Text>
      </FieldGroup.Section>
    )
  if (made)
    return (
      <FieldGroup.Section title="Backup">
        <Text>{'Backup code · ' + made.code}</Text>
        <ListItem
          testID="backup-code"
          leading={<RowIcon name={ROW_ICONS.share} />}
          supportingText={<Supporting>Write it down, or keep it in a password manager</Supporting>}
          onPress={() => void Share.share({ message: made.code }).catch(() => {})}
        >
          Copy or save the code
        </ListItem>
        <ListItem
          testID="backup-file"
          leading={<RowIcon name={ROW_ICONS.open} />}
          supportingText={
            <Supporting>
              {[
                sizeLabel(made.bytes),
                count(made.photos, 'photo'),
                made.missing && count(made.missing, 'missing photo'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Supporting>
          }
          onPress={() =>
            void run('Could not save the backup', async () => {
              await Sharing.shareAsync(made.uri, {
                mimeType: 'application/octet-stream',
                UTI: 'public.data',
                dialogTitle: 'Save backup',
              })
            })
          }
        >
          Save the backup file
        </ListItem>
        <ListItem
          onPress={() => {
            release(made.uri)
            setMade(undefined)
          }}
        >
          Done
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            The file opens only with this code, and the code is not kept anywhere. Without it nobody can read the
            backup, including you. Keep the two apart.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    )
  if (picked)
    return (
      <FieldGroup.Section title="Restore a backup">
        <Text>{picked.name}</Text>
        <TextInput
          testID="backup-code-entry"
          value={typed}
          onChangeText={setCode}
          placeholder="Backup code"
          accessibilityLabel="Backup code"
          autoCorrect={false}
          autoCapitalize="characters"
        />
        <ListItem testID="backup-restore" onPress={() => void restore()}>
          {readBackupCode(code) ? 'Restore' : 'Enter the 26-character code'}
        </ListItem>
        <ListItem onPress={cancel}>Cancel</ListItem>
        <FieldGroup.SectionFooter>
          <Text>Adds what is missing here. Nothing on this phone is removed or replaced by an older copy.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    )
  return (
    <FieldGroup.Section title="Backup">
      <ListItem testID="backup-create" leading={<RowIcon name={ROW_ICONS.offline} />} onPress={() => void create()}>
        Back up this phone
      </ListItem>
      <ListItem testID="backup-open" leading={<RowIcon name={ROW_ICONS.restart} />} onPress={() => void choose()}>
        Restore a backup
      </ListItem>
      <FieldGroup.SectionFooter>
        <Text>
          One encrypted file with your library, notes, tracks, photos, forms, field packs and trip plan. Downloaded and
          imported maps are left out, and a track still recording is not in it until you save it.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

function release(uri: string | undefined) {
  if (!uri) return
  try {
    const file = new File(uri)
    if (file.exists) file.delete()
  } catch {
    // The system empties the cache folder itself.
  }
}
