import { useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { nordicDestinations, skiDestinations } from '@/pages/dev-ski-hills/skiDestinations'
import { DangerButton } from '../components/native/DangerButton'
import { Progress } from '../components/native/Progress'
import { RowContent } from '../components/native/RowContent'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { sizeLabel } from '../offline/area'
import { hillBytes, hills, type SkiId, type SkiMapId } from './catalogue'
import { publishedVersion } from './storage'
import type { OpenHill } from './useHill'
import type { SkiCopies } from './useSkiCopies'

/** Whether the site has a newer version of a saved hill. Without a connection the copy is simply the one there is. */
function useUpdate(id: SkiId, version: string | undefined, visible: boolean) {
  const [latest, setLatest] = useState<{ id: SkiId; version: string }>()
  useEffect(() => {
    if (!version || !visible) return
    const stop = new AbortController()
    void publishedVersion(id, stop.signal).then(
      (next) => {
        if (!stop.signal.aborted) setLatest({ id, version: next })
      },
      () => {},
    )
    return () => stop.abort()
  }, [id, version, visible])
  return !!version && latest?.id === id && latest.version !== version
}

function Offline({ id, open, copies, visible }: { id: SkiId; open?: OpenHill; copies: SkiCopies; visible: boolean }) {
  const { name } = skiDestinations[id]
  const { saving, save, cancel, remove } = copies
  const copy = copies.copies.find((h) => h.id === id)
  const update = useUpdate(id, copy?.version, visible)
  function confirmRemove() {
    Alert.alert('Remove ' + name + ' from this phone?', 'You can still open it with a connection.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove(id) },
    ])
  }
  if (saving)
    return (
      <>
        <ListItem
          leading={<RowIcon name={ROW_ICONS.offline} />}
          supportingText={<Supporting>{Math.round(saving.fraction * 100) + '% saved'}</Supporting>}
        >
          {'Saving ' + skiDestinations[saving.id].name}
        </ListItem>
        <RowContent>
          <Progress value={saving.fraction} />
        </RowContent>
        <ListItem testID="ski-cancel-save" onPress={cancel}>
          Cancel
        </ListItem>
      </>
    )
  if (!copy)
    return (
      <ListItem
        testID="ski-save"
        leading={<RowIcon name={ROW_ICONS.update} />}
        supportingText={
          <Supporting>
            {'Trail map, 3D terrain and ride' + (open ? ' · ' + sizeLabel(hillBytes(open.files.hill)) : '')}
          </Supporting>
        }
        onPress={() => save(id)}
      >
        Save for offline
      </ListItem>
    )
  return (
    <>
      {update && (
        <ListItem
          testID="ski-update"
          leading={<RowIcon name={ROW_ICONS.update} />}
          supportingText={<Supporting>A newer version of this hill is available</Supporting>}
          onPress={() => save(id)}
        >
          Update offline copy
        </ListItem>
      )}
      <ListItem
        leading={<RowIcon name={ROW_ICONS.offline} />}
        supportingText={<Supporting>{sizeLabel(copy.bytes)}</Supporting>}
      >
        Saved on this phone
      </ListItem>
      <RowContent>
        <DangerButton testID="ski-remove" label="Remove offline copy…" onPress={confirmRemove} />
      </RowContent>
    </>
  )
}

/** The hills, and the open hill's copy on the phone. It stays up while another hill loads behind it. */
export function HillsSheet({
  id,
  open,
  copies,
  visible,
  close,
  choose,
  openOnline,
}: {
  id: SkiId
  open?: OpenHill
  copies: SkiCopies
  visible: boolean
  close(): void
  choose(id: SkiId): void
  /** A map that is only online covers the screen, so it opens once the sheet has gone. */
  openOnline(id: SkiMapId): void
}) {
  const next = useRef<SkiMapId | undefined>(undefined)
  const destination = skiDestinations[id]
  const data = open?.content.data
  return (
    <Sheet
      visible={visible}
      title="Ski Hills"
      onClose={close}
      onDismiss={() => {
        if (next.current) openOnline(next.current)
        next.current = undefined
      }}
    >
      <FieldGroup.Section title="Choose a hill">
        {hills.map((h) => (
          <ListItem
            key={h.id}
            testID={'ski-hill-' + h.id}
            leading={<RowIcon name={h.id === id ? ROW_ICONS.selected : ROW_ICONS.trail} />}
            supportingText={
              <Supporting>
                {h.place + (copies.copies.some((copy) => copy.id === h.id) ? ' · Saved offline' : '')}
              </Supporting>
            }
            onPress={() => choose(h.id)}
          >
            {h.name}
          </ListItem>
        ))}
        {Object.values(nordicDestinations).map((h) => (
          <ListItem
            key={h.id}
            testID={'ski-hill-' + h.id}
            leading={<RowIcon name={ROW_ICONS.online} />}
            supportingText={<Supporting>{h.place + ' · Cross-country · Online'}</Supporting>}
            onPress={() => {
              next.current = h.id
              close()
            }}
          >
            {h.name}
          </ListItem>
        ))}
      </FieldGroup.Section>
      <FieldGroup.Section title={destination.name}>
        {data && <Text>{data.runs.length + ' runs · ' + data.lifts.length + ' lifts'}</Text>}
        <Offline id={id} open={open} copies={copies} visible={visible} />
        <FieldGroup.SectionFooter>
          <Text>
            {'Hills open from the internet. Save one to use it without a signal.' +
              (data
                ? ' OpenStreetMap contributors (ODbL) · ' +
                  data.osmDate +
                  (destination.treeSource === 'chmv2'
                    ? '. Terrain © NRCan. Trees estimated from Meta and WRI CHMv2.'
                    : '. Terrain and trees © NRCan.') +
                  (data.approximateExtent ? ' The outline is the approximate model extent.' : '')
                : '') +
              ' Check local signs for closures.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </Sheet>
  )
}
