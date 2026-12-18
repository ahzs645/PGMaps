import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useRef, useState } from 'react'
import { Alert, Share } from 'react-native'
import { levels, facilityName, accessNote } from '@/pages/dev-indoor-maps/facilityRoutes'
import { floorName } from '@/pages/dev-indoor-maps/campus'
import { withBase } from '../maps/source'
import { BareRow } from '../components/native/BareRow'
import { FilterSearch } from '../components/native/FilterSearch'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import {
  destinationId,
  instructionLink,
  isMainFloor,
  levelOf,
  type Destination,
  type Level,
  type Profile,
} from './model'
import type { CampusController } from './useCampus'

export function levelTitle(level: Level) {
  return isMainFloor(level) ? floorName(level) : levels[level]
}
export function detail(place: Destination) {
  const level = levelOf(place)
  if (!level) return 'Campus path'
  if ('key' in place) return [floorName(place.floor), place.description].filter(Boolean).join(' · ')
  return facilityName(level.startsWith('14') ? '14' : '11') + ' · ' + levelTitle(level)
}
const titles = {
  search: 'Find a place',
  from: 'Starting point',
  to: 'Destination',
  directions: 'Directions',
  steps: 'Route steps',
  about: 'Map information',
}

export function CampusSheet({
  c,
  showAttribution,
  home,
  makeDefault,
}: {
  c: CampusController
  showAttribution(): void
  /** Whether Field opens on this map; the information sheet offers the choice, as a mini map's does. */
  home: boolean
  makeDefault(home: boolean): void
}) {
  // MapLibre presents its own dialog from the map's information button.
  // Give that presentation back to the map only once the sheet is gone.
  const pendingAttribution = useRef(false)
  const { data, from, to, panel, trip, profile, outside, lift, routing } = c
  const finding = panel === 'search' || panel === 'from' || panel === 'to'
  const sport = [from, to].some((p) => p && 'id' in p && p.id.startsWith('14-'))
  const link = withBase('/dev/indoor-maps/') + (trip ? instructionLink(trip, c.index) : '')
  const share = () => void Share.share({ message: link }).catch((e) => Alert.alert('Unable to share', String(e)))
  return (
    <Sheet
      visible={!!panel}
      compactHeader={panel !== 'about'}
      full={panel !== 'about'}
      title={titles[panel ?? 'search']}
      onClose={c.closePanel}
      onDismiss={() => {
        if (!pendingAttribution.current) return
        pendingAttribution.current = false
        showAttribution()
      }}
      action={
        panel === 'from' || panel === 'to'
          ? { label: 'Directions', onPress: () => c.open('directions') }
          : panel === 'steps' || panel === 'about'
            ? { label: 'Share', onPress: share }
            : undefined
      }
    >
      {finding ? (
        <>
          <FieldGroup.Section>
            <BareRow>
              <FilterSearch
                key={panel}
                regular
                autoFocus
                testID="indoor-search"
                prompt="Room, name or path"
                value={c.field}
                onChange={c.search}
                hasText={!!c.query}
              />
            </BareRow>
          </FieldGroup.Section>
          <FieldGroup.Section title={c.query.trim() ? 'Matches' : 'Suggested places'}>
            {c.results?.map((place) => (
              <ListItem
                key={destinationId(place)}
                onPress={() => c.choose(place)}
                supportingText={<Supporting>{detail(place)}</Supporting>}
                leading={<RowIcon name={levelOf(place) ? ROW_ICONS.place : ROW_ICONS.trail} />}
              >
                {place.name}
              </ListItem>
            ))}
            {!c.results ? (
              <Text>Searching…</Text>
            ) : !c.results.length ? (
              <Text>No matches. Try a room number or building name.</Text>
            ) : null}
          </FieldGroup.Section>
        </>
      ) : panel === 'directions' ? (
        <>
          <FieldGroup.Section>
            <ListItem
              testID="indoor-from"
              leading={<RowIcon name={ROW_ICONS.place} />}
              onPress={() => c.open('from')}
              supportingText={from ? <Supporting>{'From · ' + detail(from)}</Supporting> : undefined}
            >
              {from?.name ?? 'Choose starting point'}
            </ListItem>
            <ListItem
              testID="indoor-to"
              leading={<RowIcon name={ROW_ICONS.directions} />}
              onPress={() => c.open('to')}
              supportingText={to ? <Supporting>{'To · ' + detail(to)}</Supporting> : undefined}
            >
              {to?.name ?? 'Choose destination'}
            </ListItem>
            {from || to ? <ListItem onPress={c.swap}>Reverse direction</ListItem> : null}
          </FieldGroup.Section>
          <FieldGroup.Section title="Route preferences">
            <Picker
              accessibilityLabel="Route profile"
              selectedValue={profile}
              onValueChange={(value: Profile) => c.setProfile(value)}
            >
              {data?.profiles.map((item) => (
                <Picker.Item key={item.value} label={item.label} value={item.value} />
              ))}
            </Picker>
            {from && to && 'key' in from && 'key' in to && profile === 'walk' ? (
              <Switch label="Route via outdoors" value={outside} onValueChange={c.setOutside} />
            ) : null}
            {sport && profile === 'walk' ? (
              <Switch label="Use Sport Centre elevator" value={lift} onValueChange={c.setLift} />
            ) : null}
            {from && to ? (
              <ListItem
                testID="indoor-route"
                leading={<RowIcon name={ROW_ICONS.directions} />}
                onPress={
                  routing
                    ? undefined
                    : () =>
                        c.route({
                          from,
                          to,
                          profile,
                          outside: outside && 'key' in from && 'key' in to,
                          lift: sport && lift,
                        })
                }
              >
                {routing ? 'Finding route…' : 'Show route'}
              </ListItem>
            ) : null}
            {c.error ? <Text>{c.error}</Text> : null}
          </FieldGroup.Section>
          <FieldGroup.Section title="Try a route">
            {data?.examples.map(([a, b], i) => (
              <ListItem
                key={i}
                testID={'indoor-example-' + i}
                leading={<RowIcon name={ROW_ICONS.directions} />}
                onPress={() =>
                  c.route({ from: a, to: b, profile: i === 0 ? 'nosteps' : 'walk', outside: false, lift: i === 2 })
                }
                supportingText={
                  <Supporting>
                    {
                      [
                        'Lift to Floor 2',
                        'Outdoor walking preview',
                        'Via reception and lobby elevator',
                        'Indoor walk on Floor 1',
                      ][i]
                    }
                  </Supporting>
                }
              >
                {a.name + ' → ' + b.name}
              </ListItem>
            ))}
          </FieldGroup.Section>
        </>
      ) : panel === 'steps' && trip ? (
        <>
          <FieldGroup.Section>
            <ListItem
              supportingText={<Supporting>{trip.distance + ' · ' + trip.steps.length + ' steps'}</Supporting>}
              onPress={() => c.show()}
            >
              Route overview
            </ListItem>
            <ListItem onPress={() => c.open('directions')}>Edit directions</ListItem>
            {trip.warnings.length ? <AccessNotes warnings={trip.warnings} /> : null}
          </FieldGroup.Section>
          <FieldGroup.Section title="Instructions">
            {trip.steps.map((step, i) => (
              <ListItem
                key={i}
                testID={'indoor-step-' + i}
                onPress={() => c.show(i)}
                trailing={i === c.index ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                supportingText={<Supporting>{step.level ? levelTitle(step.level) : 'Campus'}</Supporting>}
              >
                {i + 1 + '. ' + step.message}
              </ListItem>
            ))}
          </FieldGroup.Section>
          <FieldGroup.Section>
            <ListItem onPress={c.end}>End directions</ListItem>
          </FieldGroup.Section>
        </>
      ) : panel === 'about' ? (
        <>
          <FieldGroup.Section>
            <ListItem
              testID="indoor-make-default"
              leading={<RowIcon name={{ ios: home ? 'star.fill' : 'star', android: 'star' }} />}
              onPress={() => makeDefault(!home)}
            >
              {home ? 'Use Explorer as default' : 'Make default'}
            </ListItem>
          </FieldGroup.Section>
          <FieldGroup.Section title="Campus sources">
            <Text>Building outlines under the Open Government Licence – City of Prince George</Text>
            <Text>Roads © OpenStreetMap contributors, ODbL 1.0</Text>
            <Text>UNBC trail map · OpenIndoorMaps · GeoToolkit</Text>
            <ListItem
              testID="indoor-basemap-credits"
              trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
              onPress={() => {
                pendingAttribution.current = true
                c.closePanel()
              }}
            >
              Basemap credits
            </ListItem>
          </FieldGroup.Section>
          <FieldGroup.Section title="UNBC · Prince George">
            <Text>
              {(data?.count ?? 0).toLocaleString() +
                ' indoor destinations. Select a building number or a walking path on the campus map. Pinch to zoom in on rooms.'}
            </Text>
            <Text>
              Orange dashes are estimated connections. Outdoor grades, entrances and door access need confirmation.
              Follow posted restrictions.
            </Text>
            <Text>{'Northern Sport Centre · ' + accessNote('14')}</Text>
            <Text>{'Enhanced Forestry Laboratory · ' + accessNote('11')}</Text>
          </FieldGroup.Section>
          <FieldGroup.Section title="Visitor licences">
            <Text>{c.notices}</Text>
          </FieldGroup.Section>
        </>
      ) : null}
    </Sheet>
  )
}

function AccessNotes({ warnings }: { warnings: string[] }) {
  const [expanded, toggle] = useState(false)
  return (
    <>
      <ListItem
        testID="indoor-notes"
        onPress={() => toggle(!expanded)}
        leading={<RowIcon name={{ ios: 'exclamationmark.triangle', android: 'warning' }} />}
        trailing={
          <RowIcon
            name={
              expanded ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }
            }
            tone="muted"
          />
        }
      >
        {'Access and route notes (' + warnings.length + ')'}
      </ListItem>
      {expanded ? warnings.map((message) => <Text key={message}>{message}</Text>) : null}
    </>
  )
}
