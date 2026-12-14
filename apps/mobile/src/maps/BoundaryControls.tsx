import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { regions, referenceLevels, type AreaLevel } from '@/lib/mapApps/boundaries'
import { openingViews } from '@/lib/mapApps/defaults'
import { boundaryLabel } from '@/lib/mapApps/legend'
import { cameraFor } from '@/lib/mapApps/places'
import { Choose } from '../tools/controls'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { Workspace } from './useMapWorkspace'

export function BoundaryControls({ w }: { w: Workspace }) {
  if (w.inField) return null
  const { reference, level, displayed, options, select } = w.boundary
  const measured = !!options
  const active = measured ? displayed : reference.displayed
  const airDefault = openingViews.air.level
  const choices =
    options ??
    (w.app.id === 'air' ? [airDefault, ...referenceLevels.filter((level) => level !== airDefault)] : referenceLevels)
  const requested = measured ? level : reference.level
  const areas = measured && displayed ? w.toolInputs.places : reference.overlay?.areas
  const pending = measured ? w.pending : reference.pending
  const error = measured ? w.error : reference.issue
  const counts = reference.overlay?.max
  const label = boundaryLabel(w.app.id, active ?? (w.offline && w.app.id === 'canue' ? 'da' : undefined))
  if (w.offline && !w.features.areas) return null
  return (
    <>
      <FieldGroup.Section title={measured ? 'Boundaries' : 'Reference boundaries'}>
        {w.offline ? (
          <Text>{label}</Text>
        ) : (
          <Picker
            testID="boundary-level"
            accessibilityLabel="Boundaries"
            selectedValue={requested ?? 'none'}
            onValueChange={(next: AreaLevel | 'none') => {
              if (measured) {
                if (next !== 'none') select(next)
              } else reference.select(next === 'none' ? undefined : next)
            }}
          >
            {!measured ? <Picker.Item value="none" label="No overlay" /> : null}
            {choices.map((key) => (
              <Picker.Item value={key} label={regions[key].label} key={key} />
            ))}
          </Picker>
        )}
        {w.features.areas && !w.features.drought ? (
          <ListItem
            testID="toggle-boundaries"
            onPress={() => w.setContrast(!w.contrast)}
            trailing={w.contrast ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
          >
            Emphasize outlines
          </ListItem>
        ) : null}
        {error && !w.offline ? (
          <ListItem onPress={measured ? w.retry : reference.retry}>Retry loading boundaries</ListItem>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>
            {w.offline
              ? 'This download keeps its saved boundaries.'
              : pending || error
                ? (error || 'Loading boundaries…') + (active ? ' Showing ' + label + '.' : '')
                : measured
                  ? (w.app.id === 'canue' ? 'Areas without readings remain unfilled. ' : '') +
                    (active ? regions[active].credit : 'Choose a geography for this measure.')
                  : counts !== undefined
                    ? 'Total sensors · 0 to ' + counts + ' per area. Darker blue means more sensors.'
                    : active
                      ? regions[active].credit + ' · Outlines only. Map results stay unchanged.'
                      : w.app.id === 'air'
                        ? 'Choose boundaries to compare total sensors by area.'
                        : 'Add outlines without changing the map data.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {areas?.length && active && !error && !pending ? (
        <Choose
          key={active}
          label="Area"
          prompt="Find and zoom to an area"
          options={areas}
          onPick={(p) => {
            const reader = w.presentation.reader
            if (!reader) return w.fitResults([p])
            const camera = p.geometry && cameraFor(p.geometry)
            if (camera) {
              reader.focusArea(camera)
              w.toolInputs.preview(camera)
            }
          }}
        />
      ) : null}
    </>
  )
}
