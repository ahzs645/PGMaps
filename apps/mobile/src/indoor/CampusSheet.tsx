import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useRef, useState } from 'react'
import { Alert, Linking, Share } from 'react-native'
import { facilityName, accessNote } from '@/pages/dev-indoor-maps/facilityRoutes'
import { placeDescription } from '@/pages/dev-indoor-maps/modelNumbers'
import { floorName } from '@/pages/dev-indoor-maps/campus'
import { withBase } from '../maps/source'
import { BareRow } from '../components/native/BareRow'
import { FilterSearch } from '../components/native/FilterSearch'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { SeriesChart } from '../widgets/SeriesChart'
import {
  destinationId,
  instructionLink,
  levelOf,
  levelTitle,
  slopeChart,
  type Destination,
  type OfficeRow,
  type Profile,
} from './model'
import type { CampusController } from './useCampus'
import { RowContent } from '../components/native/RowContent'

export function detail(place: Destination) {
  const level = levelOf(place)
  if (!level) return 'Campus path'
  if ('key' in place) return [floorName(place.floor), placeDescription(place)].filter(Boolean).join(' · ')
  return facilityName(level.startsWith('14') ? '14' : '11') + ' · ' + levelTitle(level)
}
const titles = {
  search: 'Find a place',
  from: 'Starting point',
  to: 'Destination',
  directions: 'Directions',
  entrances: 'Entrances',
  steps: 'Route steps',
  about: 'Map information',
  offices: 'Offices and services',
  here: 'At this place',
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
  const chart = panel === 'steps' && trip?.slope ? slopeChart(trip.slope) : undefined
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
        panel === 'offices'
          ? { label: 'Search', onPress: () => c.open('search') }
          : panel === 'from' || panel === 'to' || panel === 'entrances'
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
                prompt={panel === 'search' && c.drawing ? 'Room, office or person' : 'Room, office, person or locker'}
                value={c.field}
                onChange={c.search}
                hasText={!!c.query}
              />
            </BareRow>
          </FieldGroup.Section>
          {panel === 'search' && !c.query.trim() ? (
            <FieldGroup.Section>
              <ListItem
                testID="indoor-offices"
                leading={<RowIcon name={{ ios: 'building.2', android: 'apartment' }} />}
                trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
                onPress={() => c.open('offices')}
              >
                Offices and services
              </ListItem>
            </FieldGroup.Section>
          ) : null}
          {c.offices.length ? (
            <FieldGroup.Section title="Offices and people">
              {c.offices.map((row) => (
                <Office key={row.key} row={row} onPress={rowAction(row, c)} />
              ))}
            </FieldGroup.Section>
          ) : null}
          {c.offices.length && c.results && !c.results.length && !c.locations.length ? null : (
            <FieldGroup.Section title={c.query.trim() ? 'Rooms and paths' : 'Suggested places'}>
              {c.locations.map((location) => (
                <ListItem
                  key={location.floor + '/' + location.number}
                  onPress={() => (panel === 'search' ? c.locate(location) : location.way && c.choose(location.way))}
                  supportingText={
                    <Supporting>
                      {[floorName(location.floor), placeDescription(location, !!location.way)]
                        .filter(Boolean)
                        .join(' · ')}
                    </Supporting>
                  }
                  leading={<RowIcon name={ROW_ICONS.place} />}
                >
                  {location.alias ? location.number + ' · ' + location.alias : location.number}
                </ListItem>
              ))}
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
              ) : !c.results.length && !c.locations.length ? (
                <Text>No matches. Try a room number, an office or a building name.</Text>
              ) : null}
            </FieldGroup.Section>
          )}
        </>
      ) : panel === 'offices' ? (
        data?.offices.map(({ title, rows }) => (
          <FieldGroup.Section key={title} title={title}>
            {rows.map((row) => (
              <Office key={row.key} row={row} onPress={rowAction(row, c)} />
            ))}
          </FieldGroup.Section>
        ))
      ) : panel === 'here' ? (
        c.here?.rows.map((row) => (
          <FieldGroup.Section key={row.key}>
            <Office row={row} />
            {row.url ? (
              <ListItem leading={<RowIcon name={ROW_ICONS.online} />} onPress={() => visit(row.url!)}>
                {row.booking ? 'Book this room' : row.person ? 'Open UNBC profile' : 'Open website'}
              </ListItem>
            ) : null}
          </FieldGroup.Section>
        ))
      ) : panel === 'entrances' ? (
        <>
          <FieldGroup.Section>
            <Text>
              Turn off a door to leave it out of outdoor directions. Check each entrance on site before using it.
            </Text>
            {data?.entranceError ? <Text>{data.entranceError}</Text> : null}
            {c.excluded.length ? <ListItem onPress={c.restoreEntrances}>Allow all entrances</ListItem> : null}
          </FieldGroup.Section>
          {data?.entrances.map(({ room, building, note }) => (
            <FieldGroup.Section key={room} title={building}>
              <Switch
                testID={'indoor-entrance-' + room}
                label={'Allow ' + room}
                value={!c.excluded.includes(room)}
                onValueChange={(allowed) => c.allowEntrance(room, allowed)}
              />
              <FieldGroup.SectionFooter>
                <Text>{note}</Text>
              </FieldGroup.SectionFooter>
            </FieldGroup.Section>
          ))}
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
            <ListItem
              testID="indoor-entrances"
              onPress={() => c.open('entrances')}
              trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
            >
              {c.excluded.length ? 'Entrances · ' + c.excluded.length + ' excluded' : 'Review entrances'}
            </ListItem>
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
          <SlopeControl c={c} />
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
            {trip.notices.map((notice) => (
              <Text key={notice}>{notice}</Text>
            ))}
            {trip.warnings.length ? <AccessNotes warnings={trip.warnings} /> : null}
          </FieldGroup.Section>
          {chart ? (
            <SeriesChart {...chart} title="Outdoor walk" names={['Ground elevation']} unit="m" />
          ) : trip.overview?.walks.some((walk) => walk.length > 1) ? (
            <FieldGroup.Section title="Outdoor walk">
              <Text>No ground heights available for this walk.</Text>
            </FieldGroup.Section>
          ) : null}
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
          <FieldGroup.Section title="Floor display">
            {!c.drawing ? <Switch label="Show theatre steps" value={c.theatre} onValueChange={c.setTheatre} /> : null}
            {!c.drawing ? (
              <Switch label="Use WebGL for 3D floors" value={c.webMesh} onValueChange={c.setWebMesh} />
            ) : null}
            {c.mode === '3d' && !c.drawing && !c.loading ? (
              <Text>
                {c.webMesh && c.rendered === c.level
                  ? 'Local WebGL floor model active'
                  : 'MapLibre Native 3D floor active'}
              </Text>
            ) : null}
            {c.integratedOnly ? (
              <Text>The Library and Building 09 lower floors are on the campus map.</Text>
            ) : (
              <ListItem
                testID="indoor-renderer"
                supportingText={
                  <Supporting>
                    {c.drawing ? 'Showing the separate floor drawing' : 'Rooms and routes on the campus map'}
                  </Supporting>
                }
                onPress={c.toggleDrawing}
              >
                {c.drawing ? 'Use campus map' : 'Use separate floor drawing'}
              </ListItem>
            )}
          </FieldGroup.Section>
          <SlopeControl c={c} />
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
            <Text>Outdoor grades, door access and step-free passage are not surveyed. Follow posted restrictions.</Text>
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

const visit = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('Unable to open the page'))

/** A row with a room goes to it. One without opens its own page, as a study room's opens its booking. */
function rowAction(row: OfficeRow, c: CampusController) {
  if (row.place || row.location) return () => c.chooseOffice(row)
  return row.url ? () => visit(row.url!) : undefined
}

function Office({ row, onPress }: { row: OfficeRow; onPress?(): void }) {
  return (
    <ListItem
      leading={
        <RowIcon
          name={row.person ? { ios: 'person', android: 'person' } : { ios: 'building.2', android: 'apartment' }}
        />
      }
      trailing={
        !row.place && !row.location && row.url && onPress ? <RowIcon name={ROW_ICONS.online} tone="muted" /> : undefined
      }
      supportingText={<Supporting>{row.detail}</Supporting>}
      onPress={onPress}
    >
      {row.name}
    </ListItem>
  )
}

function SlopeControl({ c }: { c: CampusController }) {
  return (
    <FieldGroup.Section title="Campus outdoors">
      <Switch testID="indoor-slopes" label="Colour paths by slope" value={c.slopes} onValueChange={c.setSlopes} />
      {c.slopes ? (
        <FieldGroup.SectionFooter>
          <Text>
            {c.grades === null
              ? 'Path slopes unavailable. Turn this off and on to retry.'
              : !c.grades
                ? 'Reading campus heights…'
                : 'Estimated from LidarBC ground heights. Slopes do not change the route or confirm step-free access.'}
          </Text>
        </FieldGroup.SectionFooter>
      ) : null}
    </FieldGroup.Section>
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
      {expanded ? (
        <RowContent>
          {warnings.map((message) => (
            <Text key={message}>{message}</Text>
          ))}
        </RowContent>
      ) : null}
    </>
  )
}
