import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useRef, useState } from 'react'
import { Alert, Keyboard } from 'react-native'
import { MAX_MINI_APP_BYTES, miniAppUrl } from '@/lib/mapApps/miniApp'
import { haptic } from '../components/haptics'
import { DangerButton } from '../components/native/DangerButton'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { importMiniApp, sizeLabel, type SavedMiniApp } from './files'
import type { MapLibrary, MiniMapRequest, useMapLibrary } from './useMapLibrary'

type Props = MiniMapRequest &
  Pick<ReturnType<typeof useMapLibrary>, 'rows' | 'setRows' | 'defaultKey'> & {
    close(map?: SavedMiniApp): void
    confirmRemove: MapLibrary['confirmRemove']
  }

function report(error: unknown) {
  haptic.refused()
  Alert.alert('Cannot open mini map', error instanceof Error ? error.message : 'Check the file and try again.')
}

export function MiniApps({ url, close, rows, setRows, confirmRemove, defaultKey }: Props) {
  const address = useNativeState(url ?? '')
  const [input, setInput] = useState(url ?? '')
  const [current, setCurrent] = useState<SavedMiniApp>()
  const [closing, setClosing] = useState(false)
  const [status, progress] = useState('')
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])

  async function add(link?: string) {
    if (!rows || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    progress(link ? 'Downloading…' : 'Opening ZIP…')
    try {
      const saved = await importMiniApp(link, { signal: controller.signal, progress })
      if (!saved) return
      haptic.done()
      setRows((previous) => [saved, ...(previous ?? [])])
      address.set('')
      setInput('')
      setCurrent(saved)
    } catch (error) {
      if (!controller.signal.aborted) report(error)
    } finally {
      controller.abort()
      operation.current = null
      progress('')
    }
  }

  function download() {
    Keyboard.dismiss()
    try {
      const link = miniAppUrl(input, __DEV__)
      Alert.alert('Download mini map?', 'Field will download and store a copy on this device.\n\n' + link, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Download', onPress: () => void add(link) },
      ])
    } catch (e) {
      report(e)
    }
  }

  return (
    <Sheet
      title="Mini maps"
      full
      visible={!current && !closing}
      locked={!!status}
      onClose={() => {
        if (operation.current) operation.current.abort()
        else if (!current) setClosing(true)
      }}
      onDismiss={() => {
        if (current || closing) close(current)
      }}
    >
      {status || !rows ? (
        <FieldGroup.Section>
          <Text>{status || 'Reading saved maps…'}</Text>
          {status ? <ListItem onPress={() => operation.current?.abort()}>Cancel import</ListItem> : null}
        </FieldGroup.Section>
      ) : (
        <>
          <FieldGroup.Section title="Add a map">
            <ListItem testID="mini-app-import" onPress={() => void add()} leading={<RowIcon name={ROW_ICONS.open} />}>
              Open ZIP
            </ListItem>
            <TextInput
              testID="mini-app-url"
              value={address}
              onChangeText={setInput}
              placeholder="https://example.org/map.zip"
              accessibilityLabel="Mini map URL"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="done"
            />
            <ListItem testID="mini-app-download" onPress={download} leading={<RowIcon name={ROW_ICONS.update} />}>
              Open link
            </ListItem>
            <FieldGroup.SectionFooter>
              <Text>
                {'Use a PGMaps mini map ZIP up to ' +
                  sizeLabel(MAX_MINI_APP_BYTES) +
                  '. Map data stays on this device. The street background uses the internet.'}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          {rows.map((entry, i) => (
            <FieldGroup.Section key={entry.key} title={i ? undefined : 'On this device'}>
              {'issue' in entry ? (
                <Text>{entry.issue}</Text>
              ) : (
                <ListItem
                  testID={'mini-app-open-' + entry.manifest.id}
                  leading={<RowIcon name={ROW_ICONS.offline} />}
                  onPress={() => setCurrent(entry)}
                  supportingText={
                    <Supporting>
                      {(entry.key === defaultKey ? 'Default · ' : '') +
                        entry.manifest.layers.length +
                        ' layers · ' +
                        sizeLabel(entry.bytes)}
                    </Supporting>
                  }
                >
                  {entry.manifest.title}
                </ListItem>
              )}
              <DangerButton label="Remove from device" onPress={() => confirmRemove(entry)} />
            </FieldGroup.Section>
          ))}
        </>
      )}
    </Sheet>
  )
}
