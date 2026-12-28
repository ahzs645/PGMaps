import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { useMemo, useState } from 'react'
import { itemLabel, type LibraryItem, type LibraryRecords } from '@/lib/library/model'
import { queryItems } from '@/lib/library/query'
import type { LibraryStore } from '@/lib/library/store'
import { distanceMetres } from '@/lib/library/geometry'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { Input } from '../field/Fields'
import { SHAPES, VIEWPOINT, chosenShape, isViewpoint, returnRoute, trailSummary } from '@/lib/library/trailItems'
import { haptic } from '../components/haptics'

export function Trails({ records, text, open }: { records: LibraryRecords; text: string; open(id: string): void }) {
  const [filter, setFilter] = useState('All trails')
  const matches = useMemo(
    () => queryItems(records.items, { text, sort: 'name', kinds: ['route', 'track', 'waypoint'] }),
    [records.items, text],
  )
  const rows = useMemo(
    () =>
      matches.flatMap((item) => {
        if (filter === 'Viewpoints') return isViewpoint(item) ? [{ item, detail: VIEWPOINT }] : []
        const summary = trailSummary(item)
        return summary && (filter === 'All trails' || summary.shape === filter) ? [{ item, detail: summary.text }] : []
      }),
    [matches, filter],
  )
  return (
    <FieldGroup.Section title={'Saved · ' + rows.length}>
      <Picker testID="trail-filter" accessibilityLabel="Trail type" selectedValue={filter} onValueChange={setFilter}>
        {['All trails', ...SHAPES, 'Viewpoints'].map((label) => (
          <Picker.Item key={label} label={label} value={label} />
        ))}
      </Picker>
      {rows.slice(0, 150).map(({ item, detail }, i) => (
        <ListItem
          key={item.id}
          testID={'trail-row-' + i}
          leading={<RowIcon name={item.kind === 'waypoint' ? ROW_ICONS.place : ROW_ICONS.trail} />}
          supportingText={<Supporting>{detail}</Supporting>}
          trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
          onPress={() => open(item.id)}
        >
          {itemLabel(item)}
        </ListItem>
      ))}
      {!rows.length ? (
        <Text>
          {text || filter !== 'All trails'
            ? 'No matches. Try another filter.'
            : 'Open a GPX file or a shared list to add trails.'}
        </Text>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          {(rows.length > 150 ? 'Showing the first 150. Search to narrow the list. ' : '') +
            'Trail types are estimated from the line unless labelled. Distances follow the saved line only.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

export function TrailActions({
  item,
  places,
  near,
  show,
  run,
  store,
}: {
  item: LibraryItem
  places: LibraryItem[]
  near?: [number, number]
  show(items: LibraryItem[], name: string): void
  store: LibraryStore
  run(job: () => Promise<string | void>): Promise<void>
}) {
  const [name, setName] = useState('')
  const summary = useMemo(() => trailSummary(item), [item])
  const retraced = useMemo(() => (summary?.shape === 'Point to point' ? returnRoute(item) : undefined), [item, summary])
  if (!summary) return null
  const chosen = chosenShape(item.tags)
  const here = near && distanceMetres(near, item.geometry) <= 100
  return (
    <>
      <FieldGroup.Section title={itemLabel(item)}>
        <ListItem
          testID="trail-show"
          leading={<RowIcon name={ROW_ICONS.trail} />}
          supportingText={
            <Supporting>
              {summary.text + ' · ' + places.length + (places.length === 1 ? ' place' : ' places')}
            </Supporting>
          }
          onPress={() => show([item, ...places], itemLabel(item))}
        >
          Show trail on map
        </ListItem>
        <Picker
          testID="trail-shape"
          accessibilityLabel="Trail type"
          selectedValue={chosen ?? ''}
          onValueChange={(value: string) =>
            void run(async () => {
              const tags = item.tags.filter((t) => !chosenShape([t]))
              await store.update(item.id, { tags: value ? [value, ...tags] : tags })
            })
          }
        >
          <Picker.Item value="" label="Estimate from line" />
          {SHAPES.map((s) => (
            <Picker.Item key={s} value={s} label={s} />
          ))}
        </Picker>
        {retraced ? (
          <ListItem
            testID="trail-return-copy"
            leading={<RowIcon name={ROW_ICONS.add} />}
            supportingText={<Supporting>Return along the same path</Supporting>}
            onPress={() =>
              void run(async () => {
                const [saved] = await store.save([retraced], { dedupe: true })
                haptic.done()
                return saved.existing
                  ? 'This out-and-back route is already saved.'
                  : 'Saved a separate out-and-back route in Trails.'
              })
            }
          >
            Save out-and-back copy
          </ListItem>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>Changing the label leaves the recorded path and distance intact.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <FieldGroup.Section title="Places along the trail">
        {places.slice(0, 30).map((place, i) => (
          <ListItem
            key={place.id}
            testID={'trail-place-' + i}
            leading={<RowIcon name={ROW_ICONS.place} />}
            supportingText={<Supporting>{isViewpoint(place) ? VIEWPOINT : 'Waypoint'}</Supporting>}
            onPress={() => show([place], itemLabel(place))}
          >
            {itemLabel(place)}
          </ListItem>
        ))}
        {here && near ? (
          <>
            <Input label="Viewpoint name" initial="" change={setName} max={120} id="trail-viewpoint-name" />
            <ListItem
              testID="trail-viewpoint-save"
              leading={<RowIcon name={ROW_ICONS.gps} />}
              onPress={() =>
                void run(async () => {
                  await store.save(
                    [
                      {
                        kind: 'waypoint',
                        title: name.trim() || 'Viewpoint · ' + itemLabel(item),
                        tags: [VIEWPOINT],
                        geometry: { type: 'Point', coordinates: near },
                      },
                    ],
                    { dedupe: true },
                  )
                  haptic.done()
                  return 'Viewpoint saved in your library.'
                })
              }
            >
              Save viewpoint here
            </ListItem>
          </>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>
            {(places.length > 30 ? 'First 30 shown. ' : '') +
              'Includes places from the same list and saved viewpoints within 100 m of the line. ' +
              (here
                ? 'Your location stays in your library.'
                : 'Move within 100 m of the trail to save a viewpoint here.')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}
