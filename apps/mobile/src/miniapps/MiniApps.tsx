import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Alert, Keyboard } from 'react-native'
import { useImportReview } from '@/components/map/mini-apps/useImportReview'
import { isLibraryAddress } from '../library/links'
import { miniMapLinkPrompt } from '@/lib/mapApps/miniMapImport'
import { MAX_MINI_APP_BYTES } from '@/lib/mapApps/miniApp'
import { driveNotice } from '@/lib/mapApps/miniMapDownload'
import { fieldMiniMapLink } from './url'
import { haptic } from '../components/haptics'
import { DangerButton } from '../components/native/DangerButton'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { importMiniApp, removePrevious, restorePrevious, sizeLabel, type SavedMiniApp } from './files'
import type { Received } from '../library/receive'
import type { MapLibrary, MiniMapRequest, useMapLibrary } from './useMapLibrary'

type Props = MiniMapRequest &
  Pick<ReturnType<typeof useMapLibrary>, 'rows' | 'setRows' | 'defaultKey'> & {
    close(map?: SavedMiniApp): void
    onIdle(idle: boolean): void
    confirmRemove: MapLibrary['confirmRemove']
    /** A trip or list link, or a site's address: the library opens it once this sheet has gone. */
    onLibrary(address: string): void
  }

function report(error: unknown) {
  haptic.refused()
  Alert.alert('Cannot open mini map', error instanceof Error ? error.message : 'Check the file and try again.')
}

const previousName = (app: SavedMiniApp) =>
  app.previous?.revision ? 'previous version (revision ' + app.previous.revision + ')' : 'previous version'

export function MiniApps({
  url,
  packageId,
  file,
  close,
  onIdle,
  rows,
  setRows,
  confirmRemove,
  defaultKey,
  onLibrary,
}: Props) {
  const address = useNativeState('')
  const [input, setInput] = useState('')
  const matched = packageId && rows?.find((row) => 'manifest' in row && row.manifest.id === packageId)
  const shared =
    url && rows
      ? miniMapLinkPrompt(new URL(url), matched && 'manifest' in matched ? matched.manifest.title : undefined)
      : undefined
  const [current, setCurrent] = useState<SavedMiniApp>()
  const [closing, setClosing] = useState(false)
  const [status, progress] = useState('')
  const { review, prompt } = useImportReview<string>(defaultKey)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])
  const idle = !url && !file && !input && !current && !closing && !status
  useEffect(() => {
    onIdle(idle)
    return () => onIdle(false)
  }, [idle, onIdle])

  async function add(source?: string | Received) {
    if (!rows || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    const sent = typeof source === 'object' ? source : undefined
    progress(typeof source === 'string' ? 'Downloading…' : 'Opening ZIP…')
    try {
      const saved = await importMiniApp(typeof source === 'object' ? source.file : source, {
        signal: controller.signal,
        progress,
        review,
        expectedId: packageId,
      })
      if (!saved) return
      haptic.done()
      setRows((previous) => [saved, ...(previous ?? []).filter((entry) => entry.key !== saved.key)])
      address.set('')
      setInput('')
      setCurrent(saved)
    } catch (error) {
      if (!controller.signal.aborted) report(error)
      else if (url || sent) setClosing(true)
    } finally {
      sent?.discard()
      controller.abort()
      operation.current = null
      progress('')
    }
  }

  // A ZIP from a computer was agreed to before it was fetched, so it goes straight to its review.
  const arrived = useRef(file)
  const openArrived = useEffectEvent(() => {
    const sent = arrived.current
    arrived.current = undefined
    if (sent) void add(sent)
  })
  const ready = !!rows
  useEffect(() => {
    if (ready) openArrived()
  }, [ready])

  function askPrevious(app: SavedMiniApp) {
    if (!app.previous) return
    const { bytes } = app.previous
    Alert.alert(
      'Go back to the ' + previousName(app) + '?',
      'The version you have now is removed from this device. Import its ZIP again to return to it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Free ' + sizeLabel(bytes) + ' instead',
          onPress: () => {
            try {
              removePrevious(app)
              setRows((rows) => rows?.map((row) => (row.key === app.key ? { ...app, previous: undefined } : row)))
            } catch (error) {
              report(error)
            }
          },
        },
        { text: 'Go back', style: 'destructive', onPress: () => void goBack(app) },
      ],
    )
  }

  async function goBack(app: SavedMiniApp) {
    if (operation.current) return
    operation.current = new AbortController()
    progress('Restoring the ' + previousName(app) + '…')
    try {
      const restored = await restorePrevious(app)
      haptic.done()
      setRows((rows) => rows?.map((row) => (row.key === app.key ? restored : row)))
      setCurrent(restored)
    } catch (error) {
      report(error)
    } finally {
      operation.current = null
      progress('')
    }
  }

  function download() {
    Keyboard.dismiss()
    if (isLibraryAddress(input)) {
      onLibrary(input.trim())
      setClosing(true)
      return
    }
    try {
      const { url: link, driveDownload } = fieldMiniMapLink(input)
      const message = driveDownload ? driveNotice : 'Field will download and store a copy on this device.\n\n' + link
      Alert.alert(driveDownload ? 'Download from Google Drive?' : 'Download mini map?', message, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Download', onPress: () => void add(link) },
      ])
    } catch (e) {
      report(e)
    }
  }

  return (
    <Sheet
      title={shared && !status ? shared.title : 'Mini maps'}
      full={!url || !!prompt}
      compactHeight={url ? 330 : undefined}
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
      {prompt ? (
        <>
          <FieldGroup.Section title={prompt.title}>
            <Text>{prompt.description}</Text>
            <Text>{'Importing · ' + prompt.incoming}</Text>
          </FieldGroup.Section>
          <FieldGroup.Section title={prompt.saved.length > 1 ? 'Choose the saved copy' : 'On this device'}>
            {prompt.saved.map((item) =>
              prompt.saved.length === 1 ? (
                <Text key={item.key}>{item.label}</Text>
              ) : (
                <ListItem key={item.key} onPress={item.select}>
                  {(item.selected ? '✓ ' : '') + item.label}
                </ListItem>
              ),
            )}
          </FieldGroup.Section>
          {prompt.changes.length ? (
            <FieldGroup.Section title="Layer changes">
              {prompt.changes.map((change, index) => (
                <Text key={index}>{change}</Text>
              ))}
            </FieldGroup.Section>
          ) : null}
          <FieldGroup.Section>
            <ListItem
              testID="mini-map-confirm-import"
              onPress={prompt.confirm}
              leading={<RowIcon name={ROW_ICONS.update} />}
            >
              {prompt.update ?? 'Open saved map'}
            </ListItem>
            {!prompt.identical ? <ListItem onPress={prompt.keep}>Keep both</ListItem> : null}
            <ListItem onPress={() => operation.current?.abort()}>Cancel</ListItem>
          </FieldGroup.Section>
        </>
      ) : status || !rows ? (
        <FieldGroup.Section>
          <Text>{status || 'Reading saved maps…'}</Text>
          {status ? <ListItem onPress={() => operation.current?.abort()}>Cancel import</ListItem> : null}
        </FieldGroup.Section>
      ) : shared ? (
        <>
          <FieldGroup.Section>
            <ListItem
              leading={<RowIcon name={ROW_ICONS.offline} />}
              supportingText={<Supporting>{shared.host}</Supporting>}
            >
              {shared.filename}
            </ListItem>
            <FieldGroup.SectionFooter>
              <Text>{shared.description}</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <FieldGroup.Section>
            <ListItem
              testID="mini-map-shared-import"
              onPress={() => void add(url)}
              leading={<RowIcon name={ROW_ICONS.update} />}
            >
              {shared.action}
            </ListItem>
            <ListItem onPress={() => setClosing(true)}>Cancel</ListItem>
          </FieldGroup.Section>
        </>
      ) : (
        <>
          <FieldGroup.Section>
            <ListItem testID="mini-app-import" onPress={() => void add()} leading={<RowIcon name={ROW_ICONS.open} />}>
              Open ZIP
            </ListItem>
          </FieldGroup.Section>
          <FieldGroup.Section title="GPX, trip, Google Drive or ZIP link">
            <TextInput
              testID="mini-app-url"
              value={address}
              onChangeText={setInput}
              placeholder="Paste a link"
              accessibilityLabel="Mini map URL"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="done"
            />
            {input.trim() ? (
              <ListItem testID="mini-app-download" onPress={download} leading={<RowIcon name={ROW_ICONS.update} />}>
                Open link
              </ListItem>
            ) : null}
            <FieldGroup.SectionFooter>
              <Text>
                {'A GPX link, Hiking Prince George trail page, shared trip or list, or a mini map ZIP up to ' +
                  sizeLabel(MAX_MINI_APP_BYTES) +
                  '. Anyone with the Drive link must be able to download the file.'}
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
                        (entry.manifest.revision ? 'Revision ' + entry.manifest.revision + ' · ' : '') +
                        entry.manifest.layers.length +
                        (entry.manifest.layers.length === 1 ? ' layer · ' : ' layers · ') +
                        sizeLabel(entry.bytes)}
                    </Supporting>
                  }
                >
                  {entry.manifest.title}
                </ListItem>
              )}
              {'manifest' in entry && entry.previous ? (
                <ListItem
                  testID={'mini-app-previous-' + entry.manifest.id}
                  leading={<RowIcon name={ROW_ICONS.restart} />}
                  onPress={() => askPrevious(entry)}
                  supportingText={
                    <Supporting>{'Kept from the last update · ' + sizeLabel(entry.previous.bytes)}</Supporting>
                  }
                >
                  {'Go back to the ' + previousName(entry)}
                </ListItem>
              ) : null}
              <DangerButton label="Remove from device" onPress={() => confirmRemove(entry)} />
            </FieldGroup.Section>
          ))}
        </>
      )}
    </Sheet>
  )
}
