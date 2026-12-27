import { useState } from 'react'
import { Alert } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { distanceMetres } from '@/lib/library/geometry'
import { itemLabel, type LibraryItem, type LibraryRecords } from '@/lib/library/model'
import type { LibraryStore } from '@/lib/library/store'
import { haptic } from '../components/haptics'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { Input } from '../field/Fields'

type Run = (job: () => Promise<string | void>) => Promise<void>

/** Visits to one place, newest first, each with a note only this phone has. */
export function JournalSection({ store, item, run }: { store: LibraryStore; item: LibraryItem; run: Run }) {
  const [note, setNote] = useState('')
  const [all, showAll] = useState(false)
  const visits = item.visits ?? []
  return (
    <FieldGroup.Section title={'Journal' + (visits.length ? ` (${visits.length})` : '')}>
      <Input label="A note for this visit" initial="" change={setNote} max={2000} lines={3} id="journal-note" />
      <ListItem
        testID="journal-check-in"
        leading={<RowIcon name={ROW_ICONS.selected} />}
        onPress={() =>
          void run(async () => {
            await store.checkIn(item.id, note)
            haptic.done()
            return 'Checked in.'
          })
        }
      >
        Check in now
      </ListItem>
      {visits.slice(0, all ? visits.length : 5).map((visit) => (
        <ListItem
          key={visit.at}
          supportingText={visit.note ? <Supporting>{visit.note}</Supporting> : undefined}
          onPress={() =>
            Alert.alert(new Date(visit.at).toLocaleString(), visit.note || 'No note.', [
              { text: 'Close', style: 'cancel' },
              {
                text: 'Delete this visit',
                style: 'destructive',
                onPress: () => void run(async () => void (await store.removeVisit(item.id, visit.at))),
              },
            ])
          }
        >
          {new Date(visit.at).toLocaleString()}
        </ListItem>
      ))}
      {visits.length > 5 && !all ? <ListItem onPress={() => showAll(true)}>Show every visit</ListItem> : null}
      <FieldGroup.SectionFooter>
        <Text>Your journal stays on this phone. Links, files and exports leave it out.</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

/** Saved places this close to the phone are offered before a new one is made. */
const HERE_METRES = 150

/** Checks in where the phone is: at a saved place nearby, or at a new one. */
export function CheckInHere({
  near,
  records,
  store,
  run,
  open,
}: {
  near?: [number, number]
  records: LibraryRecords
  store: LibraryStore
  run: Run
  open(id: string): void
}) {
  if (!near) return null
  const checkIn = (id: string) =>
    void run(async () => {
      await store.checkIn(id)
      haptic.done()
      open(id)
      return 'Checked in. Add a note under Journal.'
    })
  return (
    <FieldGroup.Section title="Journal">
      <ListItem
        testID="library-check-in-here"
        leading={<RowIcon name={ROW_ICONS.gps} />}
        supportingText={<Supporting>Keeps the time and a note, on this phone only</Supporting>}
        onPress={() => {
          const close = records.items
            .filter((item) => item.geometry?.type === 'Point')
            .map((item) => ({ item, metres: distanceMetres(near, item.geometry) }))
            .filter(({ metres }) => metres <= HERE_METRES)
            .sort((a, b) => a.metres - b.metres)
            .slice(0, 1)
          Alert.alert('Check in here', close.length ? 'You are near a place you saved.' : undefined, [
            ...close.map(({ item }) => ({ text: itemLabel(item), onPress: () => checkIn(item.id) })),
            {
              text: 'New place',
              onPress: () =>
                void run(async () => {
                  const [saved] = await store.save([
                    {
                      kind: 'waypoint',
                      title: 'Place ' + new Date().toLocaleDateString(),
                      geometry: { type: 'Point', coordinates: near },
                      source: { name: 'PGMaps Field' },
                    },
                  ])
                  checkIn(saved.item.id)
                }),
            },
            { text: 'Cancel', style: 'cancel' as const },
          ])
        }}
      >
        Check in where you are
      </ListItem>
    </FieldGroup.Section>
  )
}
