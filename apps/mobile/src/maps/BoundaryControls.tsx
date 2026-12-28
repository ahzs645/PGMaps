import { useState } from 'react'
import { Alert, Keyboard, Linking } from 'react-native'
import { site } from './source'
import { Supporting } from '../components/native/Supporting'
import { FieldGroup, ListItem, Picker, Text, TextInput, useNativeState } from '@expo/ui'
import { boundaryDirectory, regions, referenceLevels, type AreaLevel } from '@/lib/mapApps/boundaries'
import { openingViews } from '@/lib/mapApps/defaults'
import { boundaryLabel } from '@/lib/mapApps/legend'
import { cameraFor } from '@/lib/mapApps/places'
import { Choose } from '../tools/controls'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { Workspace } from './useMapWorkspace'

function BoundaryDirectory({
  choices,
  selected,
  select,
}: {
  choices: readonly AreaLevel[]
  selected?: AreaLevel
  select: (level: AreaLevel) => void
}) {
  const [query, setQuery] = useState('')
  const text = useNativeState('')
  const term = query.trim().toLowerCase()
  const matches = boundaryDirectory.filter(({ source, value, label, coverage }) =>
    [source.group, source.label, label, value, coverage].join(' ').toLowerCase().includes(term),
  )
  const groups = [...new Set(matches.map(({ source }) => source.group))]
  return (
    <>
      <FieldGroup.Section>
        <TextInput
          value={text}
          placeholder="Search boundary types"
          accessibilityLabel="Search boundary types"
          autoCorrect={false}
          returnKeyType="done"
          onChangeText={setQuery}
        />
        <ListItem
          leading={<RowIcon name={ROW_ICONS.online} />}
          onPress={() =>
            void Linking.openURL(site + '/dev/boundaries').catch(() => Alert.alert('Cannot open the boundary explorer'))
          }
        >
          Open web boundary explorer
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            {matches.length
              ? 'Select a type available on this map, then find an area by name or code.'
              : 'No matching boundary types.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {groups.map((group) => (
        <FieldGroup.Section title={group} key={group}>
          {matches
            .filter((row) => row.source.group === group)
            .map(({ source, value, label, level, coverage }) => {
              const available = level && choices.includes(level)
              const name = source.value === 'namedWatershed' ? source.label + ' · ' + label : label
              return available && level ? (
                <ListItem
                  key={value}
                  testID={'boundary-' + value}
                  supportingText={<Supporting>{coverage!}</Supporting>}
                  trailing={selected === level ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                  onPress={() => {
                    Keyboard.dismiss()
                    select(level)
                  }}
                >
                  {name}
                </ListItem>
              ) : (
                <Text key={value}>{name + (level ? ' · Other maps' : ' · Web only')}</Text>
              )
            })}
        </FieldGroup.Section>
      ))}
    </>
  )
}

export function BoundaryControls({ w, onBrowse }: { w: Workspace; onBrowse?: () => void }) {
  const [browse, setBrowse] = useState(false)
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
  const counted = reference.counted
  const label = boundaryLabel(w.app.id, active ?? (w.offline && w.app.id === 'canue' ? 'da' : undefined))
  if (w.offline && !w.features.areas) return null
  if (browse && !w.offline)
    return (
      <>
        <FieldGroup.Section title="All boundaries">
          <ListItem onPress={() => setBrowse(false)}>Close boundary list</ListItem>
        </FieldGroup.Section>
        <BoundaryDirectory
          choices={choices}
          selected={requested}
          select={(next) => {
            if (measured) select(next)
            else reference.select(next)
            setBrowse(false)
          }}
        />
      </>
    )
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
        {!w.offline ? (
          <ListItem
            testID="all-boundaries"
            leading={<RowIcon name={ROW_ICONS.search} />}
            onPress={() => {
              setBrowse(true)
              onBrowse?.()
            }}
          >
            All boundaries
          </ListItem>
        ) : null}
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
                  : counted
                    ? counted.note
                    : counts !== undefined
                      ? 'Total sensors · 0 to ' + counts + ' per area. Darker blue means more sensors.'
                      : active
                        ? regions[active].credit + ' · Outlines only. Map results stay unchanged.'
                        : w.app.id === 'ev'
                          ? 'Choose boundaries to compare stations, ports and density within the selected geography.'
                          : w.app.id === 'air'
                            ? 'Choose boundaries to compare total sensors by area.'
                            : w.app.id === 'water'
                              ? 'Choose boundaries to compare facilities or notices by area.'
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
            if (counted) return w.inspect(p)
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
