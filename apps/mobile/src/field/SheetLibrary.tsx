import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert } from 'react-native'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { DangerButton } from '../components/native/DangerButton'
import { sheetLabel, type FieldSheet } from './sheets'
import { gridRange, gridSpacing } from '@/lib/fieldNotes/elevationGrid'
import { gridFile, imageFile } from './importSheets'

export type RasterTask = { percent: number; cancel: () => void }
export function RasterProgress({ task }: { task: RasterTask }) {
  return <ListItem onPress={task.cancel}>{'Cancel GeoTIFF import · ' + task.percent + '%'}</ListItem>
}
export interface LibraryControls {
  active?: FieldSheet
  tiff: { task?: RasterTask }
  importing: boolean
  add(format: 'pdf' | 'geotiff'): void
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
    <FieldGroup.Section title="Offline map sheets">
      <ListItem
        testID="import-pdf"
        leading={<RowIcon name={ROW_ICONS.add} />}
        onPress={busy ? undefined : () => add('pdf')}
      >
        Import georeferenced PDF…
      </ListItem>
      <ListItem
        testID="import-tiff"
        leading={<RowIcon name={ROW_ICONS.add} />}
        onPress={busy ? undefined : () => add('geotiff')}
      >
        Import GeoTIFF…
      </ListItem>
      {controls.tiff.task ? (
        <RasterProgress task={controls.tiff.task} />
      ) : importing ? (
        <Text>Preparing map…</Text>
      ) : null}
      {sheets.map((s, i) => {
        const selected = active?.id === s.id
        const info =
          s.grid && (!gridFile(s).exists || gridFile(s).size !== s.grid.width * s.grid.height * 4)
            ? 'Missing grid · Import again'
            : imageFile(s).exists
              ? s.grid
                ? gridRange(s.grid)
                : s.crs + ' · ' + (s.bytes / 1e6).toFixed(1) + ' MB'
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
            {sheetLabel(s)}
          </ListItem>
        )
      })}
      {active?.grid ? (
        <Text>
          {gridSpacing(active.grid) +
            '. Tap the map for elevation. Low ground is green, ridges are pale and grey means no data.'}
        </Text>
      ) : null}
      {active ? (
        <Text>
          {(active.format === 'geotiff' ? 'GeoTIFF' : 'Page ' + active.page) +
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
              'Remove ' + sheetLabel(active) + '?',
              'The original file and your field observations will stay intact. The basemap will switch to the online map.',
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
          Choose a registered PDF up to 32 MB or a north-up GeoTIFF up to 512 MiB and 268 MP. Field saves a preview and
          up to 4 million elevation samples. Tap a saved map to fit it.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
