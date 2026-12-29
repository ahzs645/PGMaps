import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useRef, useState } from 'react'
import { Alert, Share } from 'react-native'
import type { SymbolViewProps } from 'expo-symbols'
import { facilityName, accessNote } from '@/pages/dev-indoor-maps/facilityRoutes'
import { timeBreakdown } from '@/lib/routeTools/indoorTiming'
import { instructionRow } from '@/pages/dev-indoor-maps/guideStep'
import { offerStop, avoidLabel, issueTypes, obstacle, reviewNote, type Issue } from '@/pages/dev-indoor-maps/routeHelp'
import { placeDescription } from '@/pages/dev-indoor-maps/modelNumbers'
import { floorName } from '@/pages/dev-indoor-maps/campus'
import { labelGroups, type LabelGroup } from '@/pages/dev-indoor-maps/campusMarks'
import { placeParams } from '@/pages/dev-indoor-maps/offices'
import {
  buildingLooks,
  pathDetail,
  quickSearches,
  seatedFloors,
  type BuildingLook,
  type QuickSearch,
} from '@/pages/dev-indoor-maps/presentation'
import { withBase } from '../maps/source'
import { BareRow } from '../components/native/BareRow'
import { ChoiceChips } from '../components/ChoiceChips'
import { FilterSearch } from '../components/native/FilterSearch'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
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
import { LeavingSection, SimulationPanel, StudyPanel, StudyRoomPanel, visit, WalksPanel } from './CampusPanels'
import { MARK_ICONS } from './MarkLayer'
import type { CampusChoices } from './catalogue'
import type { CampusController } from './useCampus'
import type { StudyTimes } from './useStudyTimes'
import { studyParams, studyRooms } from '@/pages/dev-indoor-maps/studyRooms.ts'
import { RowContent } from '../components/native/RowContent'

export function detail(place: Destination) {
  const level = levelOf(place)
  if (!level) return pathDetail(destinationId(place))
  if ('key' in place) return [floorName(place.floor), placeDescription(place)].filter(Boolean).join(' · ')
  return facilityName(level.startsWith('14') ? '14' : '11') + ' · ' + levelTitle(level)
}
const quickIcons: Record<QuickSearch, SymbolViewProps['name']> = {
  Library: MARK_ICONS.collection,
  Food: { ios: 'fork.knife', android: 'restaurant' },
  Coffee: MARK_ICONS.food,
  Bookstore: { ios: 'bag', android: 'shopping_bag' },
  'Lecture halls': { ios: 'person.wave.2', android: 'co_present' },
  Washrooms: MARK_ICONS.washroom,
  Lockers: MARK_ICONS.lockers,
  Parking: MARK_ICONS['visitor-parking'],
  Bus: MARK_ICONS['bus-stop'],
  Bikes: MARK_ICONS['bike-rack'],
}
const titles = {
  search: 'Find a place',
  from: 'Starting point',
  to: 'Destination',
  directions: 'Directions',
  entrances: 'Entrances',
  steps: 'Route steps',
  sign: 'Find my way from a sign',
  report: 'Report a problem',
  stop: 'Washroom on the way',
  about: 'Map information',
  offices: 'Offices and services',
  here: 'At this place',
  study: 'Library study rooms',
  live: 'Building simulation',
  room: 'Study room',
  walks: 'Walking distances',
}

export function CampusSheet({
  c,
  study,
  showAttribution,
  home,
  makeDefault,
  choices,
  choose,
}: {
  c: CampusController
  study: StudyTimes
  showAttribution(): void
  /** Whether Field opens on this map; the information sheet offers the choice, as a mini map's does. */
  home: boolean
  makeDefault(home: boolean): void
  choices?: CampusChoices
  choose(next: { look?: BuildingLook; labelsOff?: LabelGroup[] }): void
}) {
  // MapLibre presents its own dialog from the map's information button.
  // Give that presentation back to the map only once the sheet is gone.
  const pendingAttribution = useRef(false)
  const { data, from, to, panel, trip, profile, outside, lift, routing } = c
  const finding = panel === 'search' || panel === 'from' || panel === 'to'
  const sport = [from, to].some((p) => p && 'id' in p && p.id.startsWith('14-'))
  const place = c.location ?? (to && levelOf(to) ? to : undefined)
  const link =
    withBase('/dev/indoor-maps/') +
    (panel === 'study'
      ? '?' + studyParams('', study.options)
      : trip
        ? instructionLink(trip, c.index)
        : panel === 'here' && place
          ? '?' + placeParams(place)
          : '')
  const look = choices?.look ?? 'simple'
  // The seats are drawn with the real materials, on the floors that have them.
  const seated = !c.drawing && look === 'real' && seatedFloors.has(c.level)
  const seats = c.theatre === 'seats' || c.theatre === 'tablets'
  const labelsOff = choices?.labelsOff ?? []
  const chart = panel === 'steps' && trip?.slope ? slopeChart(trip.slope) : undefined
  const room = studyRooms.find(({ id }) => id === c.studyId)
  const shown = c.mark?.name ?? c.to?.name ?? c.location?.number
  function showRoom(id: number) {
    const row = data?.offices.flatMap(({ rows }) => rows).find((other) => studyOf(other) === id)
    if (row) c.chooseOffice(row)
  }
  const officeResults =
    finding && c.offices.length ? (
      <FieldGroup.Section title="Offices and people">
        {c.offices.map((row) => (
          <Office key={row.key} row={row} onPress={rowAction(row, c)} />
        ))}
      </FieldGroup.Section>
    ) : null
  const share = () => void Share.share({ message: link }).catch((e) => Alert.alert('Unable to share', String(e)))
  return (
    <Sheet
      visible={!!panel}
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
            : panel === 'room'
              ? { label: 'All rooms', onPress: () => c.open('study') }
              : panel === 'steps' || panel === 'about' || panel === 'study' || (panel === 'here' && place)
                ? { label: 'Share', onPress: share }
                : undefined
      }
    >
      {panel === 'live' ? (
        <SimulationPanel c={c} />
      ) : panel === 'sign' || panel === 'report' || panel === 'stop' ? (
        <TripHelp key={panel} c={c} />
      ) : finding ? (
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
          {!c.query.trim() ? (
            <FieldGroup.Section>
              <BareRow>
                <ChoiceChips
                  testID="indoor-quick"
                  options={quickSearches.map(({ label }) => ({ label, icon: quickIcons[label] }))}
                  onPress={(label) => {
                    const { query } = quickSearches.find((item) => item.label === label)!
                    c.field.set(query)
                    c.search(query)
                  }}
                />
              </BareRow>
            </FieldGroup.Section>
          ) : null}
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
              <ListItem
                testID="indoor-study"
                leading={<RowIcon name={{ ios: 'calendar', android: 'calendar_month' }} />}
                trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
                onPress={c.openStudy}
              >
                Library study rooms
              </ListItem>
              <ListItem
                testID="indoor-walks"
                leading={<RowIcon name={{ ios: 'figure.walk', android: 'directions_walk' }} />}
                trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
                onPress={() => c.open('walks')}
              >
                Walking distances
              </ListItem>
              <ListItem
                testID="indoor-live"
                leading={<RowIcon name={{ ios: 'building.2', android: 'apartment' }} />}
                trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
                onPress={() => c.simulate()}
              >
                Live building view (simulated)
              </ListItem>
            </FieldGroup.Section>
          ) : null}
          {!c.roomFirst && officeResults}
          {c.marks.length ? (
            <FieldGroup.Section title="Marked on the map">
              {c.marks.map((mark) => (
                <ListItem
                  key={mark.id}
                  testID={'indoor-mark-' + mark.id}
                  onPress={() => c.chooseMark(mark.id, mark.way)}
                  supportingText={<Supporting>{mark.detail}</Supporting>}
                  leading={<RowIcon name={MARK_ICONS[mark.kind]} />}
                >
                  {mark.name}
                </ListItem>
              ))}
            </FieldGroup.Section>
          ) : null}
          {(c.offices.length || c.marks.length) && c.results && !c.results.length && !c.locations.length ? null : (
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
                c.suggestion ? (
                  <ListItem
                    testID="indoor-suggestion"
                    onPress={() => {
                      if (!c.suggestion) return
                      c.field.set(c.suggestion)
                      c.search(c.suggestion)
                    }}
                  >
                    {'Did you mean ' + c.suggestion + '?'}
                  </ListItem>
                ) : (
                  <Text>{c.mapOnly ?? 'No matches. Try a room number, an office or a building name.'}</Text>
                )
              ) : null}
            </FieldGroup.Section>
          )}
          {c.roomFirst && officeResults}
        </>
      ) : panel === 'offices' ? (
        data?.offices.map(({ title, rows }) => (
          <FieldGroup.Section key={title} title={title}>
            {rows.map((row) => (
              <Office key={row.key} row={row} onPress={rowAction(row, c)} />
            ))}
          </FieldGroup.Section>
        ))
      ) : panel === 'study' ? (
        <StudyPanel c={c} study={study} />
      ) : panel === 'room' && room ? (
        <StudyRoomPanel key={room.id} room={room} study={study} show={() => showRoom(room.id)} />
      ) : panel === 'walks' ? (
        <WalksPanel c={c} name={shown} />
      ) : panel === 'here' ? (
        <>
          <FieldGroup.Section title={shown}>
            {c.mark?.note ? <Text>{c.mark.note}</Text> : null}
            {c.here?.note ? <Text>{c.here.note}</Text> : null}
            {c.mark && !c.mark.level ? null : (
              <ListItem
                testID="indoor-here-walks"
                leading={<RowIcon name={{ ios: 'figure.walk', android: 'directions_walk' }} />}
                trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
                onPress={() => c.open('walks')}
              >
                Nearest washroom and way out
              </ListItem>
            )}
          </FieldGroup.Section>
          {c.here?.rows.map((row) => (
            <FieldGroup.Section key={row.key}>
              <Office row={row} />
              {row.url ? (
                <ListItem leading={<RowIcon name={ROW_ICONS.online} />} onPress={() => visit(row.url!)}>
                  {row.booking ? 'Book this room' : row.person ? 'Open UNBC profile' : 'Open website'}
                </ListItem>
              ) : null}
              {row.booking ? (
                <ListItem
                  testID="indoor-here-study"
                  leading={<RowIcon name={{ ios: 'clock', android: 'schedule' }} />}
                  trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
                  onPress={() => c.openRoom(studyOf(row)!)}
                >
                  {study.times ? study.status(studyOf(row)!).text : 'Free times and details'}
                </ListItem>
              ) : null}
            </FieldGroup.Section>
          ))}
        </>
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
            {c.contact ? (
              <ListItem trailing={<RowIcon name={ROW_ICONS.online} />} onPress={() => visit(c.contact!.url)}>
                {'Contact ' + c.contact.name}
              </ListItem>
            ) : null}
            {c.restrictions && !routing ? (
              <ListItem supportingText={<Supporting>{c.restrictions}</Supporting>} onPress={c.clearRestrictions}>
                Clear trip exclusions
              </ListItem>
            ) : null}
          </FieldGroup.Section>
          {data?.timed || c.leaving ? <LeavingSection c={c} /> : null}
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
              supportingText={
                <Supporting>
                  {trip.guide[0].left.time + ' · ' + trip.distance + ' · ' + trip.steps.length + ' steps'}
                </Supporting>
              }
              onPress={() => c.show()}
            >
              Route overview
            </ListItem>
            <Switch label="Slower walking pace" value={c.slower} onValueChange={c.setSlower} />
            <Text>{timeBreakdown(trip.guide[0].left, c.slower)}</Text>
            {trip.service ? (
              <ListItem
                supportingText={<Supporting>{trip.service.details}</Supporting>}
                trailing={<RowIcon name={ROW_ICONS.online} />}
                onPress={() => visit(trip.service!.url)}
              >
                {trip.service.name}
              </ListItem>
            ) : null}
            {trip.stop ? (
              <ListItem supportingText={<Supporting>{trip.stop.label}</Supporting>} onPress={c.removeStop}>
                Remove stop
              </ListItem>
            ) : offerStop(from, to, outside, c.index) ? (
              <ListItem
                testID="indoor-stop"
                onPress={() => {
                  c.open('stop')
                  c.check({ washroom: true })
                }}
              >
                Washroom on the way
              </ListItem>
            ) : null}
            {trip.detour ? <Text>{trip.detour}</Text> : null}
            {c.restrictions ? (
              <ListItem supportingText={<Supporting>{c.restrictions}</Supporting>} onPress={c.clearRestrictions}>
                Clear trip exclusions
              </ListItem>
            ) : null}
            <ListItem testID="indoor-return-start" onPress={c.returnTrip}>
              Return to start
            </ListItem>
            {trip.alternative ? (
              <>
                <Text>
                  {[
                    trip.alternative.current.label,
                    trip.alternative.current.outside,
                    trip.alternative.current.via,
                  ].join(' · ')}
                </Text>
                <ListItem
                  testID="indoor-compare"
                  supportingText={<Supporting>{trip.alternative.detail + ' · ' + trip.alternative.via}</Supporting>}
                  onPress={c.switchWalk}
                >
                  {trip.alternative.label}
                </ListItem>
              </>
            ) : null}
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
            {trip.guide.map((step, i) => {
              const { title, detail } = instructionRow(step)
              return (
                <ListItem
                  key={i}
                  testID={'indoor-step-' + i}
                  onPress={() => c.show(i)}
                  trailing={i === c.index ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                  supportingText={detail ? <Supporting>{detail}</Supporting> : undefined}
                >
                  {i + 1 + '. ' + title}
                </ListItem>
              )
            })}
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
          <FieldGroup.Section title="Buildings and floors">
            <BareRow inCard>
              <SegmentedPicker
                testID="indoor-look"
                label="Buildings and floors"
                options={buildingLooks}
                value={look}
                onChange={(look: BuildingLook) => choose({ look })}
              />
            </BareRow>
          </FieldGroup.Section>
          <FieldGroup.Section title="Floor display">
            {!c.drawing ? (
              <Switch
                label="Show theatre steps"
                value={c.theatre !== 'flat'}
                onValueChange={(steps) => c.setTheatre(steps ? 'steps' : 'flat')}
              />
            ) : null}
            {seated ? (
              <Switch
                label="Show theatre seats"
                value={seats}
                onValueChange={(on) => c.setTheatre(on ? 'seats' : 'steps')}
              />
            ) : null}
            {seated && seats ? (
              <Switch
                label="Fold out the writing tablets"
                value={c.theatre === 'tablets'}
                onValueChange={(out) => c.setTheatre(out ? 'tablets' : 'seats')}
              />
            ) : null}
            {!c.drawing && look === 'simple' ? (
              <Switch label="Use WebGL for 3D floors" value={c.webMesh} onValueChange={c.setWebMesh} />
            ) : null}
            {c.mode === '3d' && look === 'simple' && !c.drawing && !c.loading ? (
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
          <FieldGroup.Section title="Labels on the map">
            {(Object.entries(labelGroups) as [LabelGroup, string][]).map(([group, label]) => (
              <Switch
                key={group}
                testID={'indoor-labels-' + group}
                label={label}
                value={!labelsOff.includes(group)}
                onValueChange={(on) =>
                  choose({ labelsOff: on ? labelsOff.filter((other) => other !== group) : [...labelsOff, group] })
                }
              />
            ))}
          </FieldGroup.Section>
          <FieldGroup.Section title="Marks">
            <Switch
              testID="indoor-safety"
              label="Safety points and reserved parking"
              value={c.safety}
              onValueChange={c.setSafety}
            />
            <FieldGroup.SectionFooter>
              <Text>
                Muster points, help phones, naloxone kits, and accessible and pregnancy parking. Search finds them at
                any time.
              </Text>
            </FieldGroup.SectionFooter>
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

/** The library's own number of a study room's row. */
export const studyOf = ({ key, booking }: OfficeRow) => (booking ? Number(key.replace('study/', '')) : undefined)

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
      <Switch
        testID="indoor-paths"
        label="Show outdoor paths"
        value={c.outdoorPaths}
        onValueChange={c.showOutdoorPaths}
      />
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

function TripHelp({ c }: { c: CampusController }) {
  const [issue, setIssue] = useState<Issue>('Hard to find')
  const { trip, index, panel, preview, checking, routing } = c
  const step = trip?.guide[index ?? 0]
  if (!step)
    return (
      <FieldGroup.Section>
        <Text>Checking this walk…</Text>
      </FieldGroup.Section>
    )
  const blocked = obstacle(step)
  const note = reviewNote(step, issue)
  return (
    <>
      {panel === 'stop' ? (
        <FieldGroup.Section>
          <Text>{'Continue to ' + c.to?.name + ' after the stop. Both walks use your route settings.'}</Text>
          {c.error && !checking && !preview ? (
            <ListItem onPress={() => c.check({ washroom: true })}>Check washrooms</ListItem>
          ) : null}
        </FieldGroup.Section>
      ) : panel === 'sign' ? (
        <FieldGroup.Section title={'Keep walking to ' + c.to?.name}>
          <BareRow>
            <FilterSearch
              regular
              autoFocus
              testID="indoor-sign"
              prompt="Sign number or PGMaps QR link"
              value={c.field}
              onChange={c.editSign}
              hasText={!!c.query}
            />
          </BareRow>
          <ListItem testID="indoor-check" onPress={!checking && c.query.trim() ? () => c.check(c.query) : undefined}>
            Check sign
          </ListItem>
        </FieldGroup.Section>
      ) : (
        <FieldGroup.Section title={step.title}>
          <Picker accessibilityLabel="What happened?" selectedValue={issue} onValueChange={setIssue}>
            {issueTypes.map((name) => (
              <Picker.Item key={name} label={name} value={name} />
            ))}
          </Picker>
          <Text>{note}</Text>
          <ListItem
            testID="indoor-review"
            onPress={() => void Share.share({ message: note }).catch((e) => Alert.alert('Unable to share', String(e)))}
          >
            Share review note
          </ListItem>
          {blocked && !preview && !checking ? (
            <ListItem onPress={() => c.check(blocked)}>{avoidLabel(blocked)}</ListItem>
          ) : null}
        </FieldGroup.Section>
      )}
      <FieldGroup.Section>
        {checking || routing ? <Text>Checking the remaining walk…</Text> : null}
        {c.error ? <Text>{'Your route is unchanged. ' + c.error}</Text> : null}
        {preview ? (
          <>
            <Text>{preview.label + '\n' + preview.summary}</Text>
            {preview.warnings.map((message) => (
              <Text key={message}>{message}</Text>
            ))}
            <ListItem testID="indoor-confirm" onPress={c.confirmCheck}>
              {panel === 'stop' ? 'Add this stop' : preview.avoid ? 'Use this route' : 'Start from this sign'}
            </ListItem>
          </>
        ) : null}
        <ListItem onPress={c.closePanel}>Keep current route</ListItem>
      </FieldGroup.Section>
    </>
  )
}
