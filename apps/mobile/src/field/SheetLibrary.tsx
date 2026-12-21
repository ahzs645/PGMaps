import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert } from 'react-native'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { DangerButton } from '../components/native/DangerButton'
import type { FieldSheet } from './sheets'
import { imageFile } from './importSheets'

export interface LibraryControls {
  active?: FieldSheet
  importing: boolean
  add(): void
  open(s: FieldSheet): void
  remove(s: FieldSheet): void
}
export function SheetLibrary({
  sheets,
  controls,
  busy,
}: {
  sheets: FieldSheet[]
  controls: LibraryControls
  busy: boolean
}) {
  const { active, importing, add, open, remove } = controls
  return (
    <FieldGroup.Section title="Offline PDF maps">
      <ListItem testID="import-pdf" leading={<RowIcon name={ROW_ICONS.add} />} onPress={busy ? undefined : add}>
        {importing ? 'Preparing map…' : 'Import georeferenced PDF…'}
      </ListItem>
      {sheets.map((s, i) => {
        const selected = active?.id === s.id
        const info = imageFile(s).exists
          ? s.crs + ' · ' + (s.bytes / 1e6).toFixed(1) + ' MB'
          : 'Missing image · Import again'
        return (
          <ListItem
            key={s.id}
            testID={'sheet-' + i}
            leading={<RowIcon name={ROW_ICONS.offline} />}
            trailing={selected ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            supportingText={<Supporting>{info}</Supporting>}
            onPress={busy ? undefined : () => open(s)}
          >
            {s.name + ' · p. ' + s.page}
          </ListItem>
        )
      })}
      {active ? (
        <Text>
          {'Page ' +
            active.page +
            ' · Registration and display checks ' +
            (active.errorM < 0.1 ? '< 0.1' : active.errorM.toFixed(1)) +
            ' m. Check against a known landmark. This estimate excludes GPS and source map errors.'}
        </Text>
      ) : null}
      {active ? (
        <DangerButton
          disabled={busy}
          label="Remove active sheet…"
          onPress={() =>
            Alert.alert(
              'Remove ' + active.name + ' · p. ' + active.page + '?',
              'The original PDF and your field observations will stay intact. The basemap will switch to the online map.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => remove(active) },
              ],
            )
          }
        />
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          Use a projected map PDF with embedded coordinates. The map frame stays on this device. Tap a saved page to fit
          it on the Field map.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
