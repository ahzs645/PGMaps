import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useState } from 'react'
import { Alert, Linking } from 'react-native'
import { figureTargets, statsFiguresUrl, type FigureTarget } from '@/pages/dev-indoor-maps/campusStatsLink'
import { buildings } from '@/pages/dev-indoor-maps/live/buildings'
import { liveModes, liveQuery, liveSelection } from '@/pages/dev-indoor-maps/live/preview'
import { scenarios } from '@/pages/dev-indoor-maps/live/scenario'
import { clockText, DAY } from '@/pages/dev-indoor-maps/live/day'
import { INDOOR_LIVE_PATH } from '@/pages/dev-indoor-maps/path'
import { levelTitle } from './model'
import { statTargets } from '@/pages/dev-indoor-maps/campusStatsTypes'
import { exitNote, liftNote, paceNote, profileName } from '@/pages/dev-indoor-maps/campusStatsView'
import { bookingPage, type StudyRoom } from '@/pages/dev-indoor-maps/libraryFeed'
import { hoursText } from '@/pages/dev-indoor-maps/openHours'
import {
  asHours,
  comingDays,
  dayText,
  freeDays,
  freeOn,
  studyArrival,
  studyLengths,
  lengthLabel,
  arrivalLabel,
  tidyHours,
  timeText,
} from '@/pages/dev-indoor-maps/studyRooms.ts'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { withBase } from '../maps/source'
import { leavingChoices, nextHalfHour } from './leaving'
import type { CampusController } from './useCampus'
import type { StudyTimes } from './useStudyTimes'

export const visit = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('Unable to open the page'))
const seatText = (count: number) => count + (count === 1 ? ' seat' : ' seats')

/** The Library's study rooms by when they are free, and its hours, as the web page lists them. */
export function StudyPanel({ c, study }: { c: CampusController; study: StudyTimes }) {
  const {
    times,
    now,
    failed,
    options,
    change,
    visit: { groups, title, details },
  } = study
  const { large, accessible, duration, after } = options
  return (
    <>
      <FieldGroup.Section>
        <ListItem
          testID="indoor-study-status"
          leading={<RowIcon name={{ ios: 'clock', android: 'schedule' }} />}
          onPress={failed ? study.retry : undefined}
          supportingText={
            <Supporting>
              {details ?? (failed ? 'Availability unknown. Tap to try again.' : 'Asking the library')}
            </Supporting>
          }
        >
          {title}
        </ListItem>
        {times ? (
          <Picker
            accessibilityLabel="Room needed for"
            selectedValue={String(duration)}
            onValueChange={(value: string) => change({ duration: Number(value) })}
          >
            {studyLengths.map((length) => (
              <Picker.Item
                key={length}
                label={length ? 'Need ' + lengthLabel(length).toLowerCase() : lengthLabel(0)}
                value={String(length)}
              />
            ))}
          </Picker>
        ) : null}
        {times && duration ? (
          <Picker
            accessibilityLabel="Arriving"
            selectedValue={String(after)}
            onValueChange={(value: string) => change({ after: Number(value) })}
          >
            {studyArrival.map((minutes) => (
              <Picker.Item
                key={minutes}
                label={'Arrive ' + arrivalLabel(minutes).toLowerCase()}
                value={String(minutes)}
              />
            ))}
          </Picker>
        ) : null}
        <ListItem onPress={() => visit(bookingPage())} trailing={<RowIcon name={ROW_ICONS.online} />}>
          Confirm times and book at the library
        </ListItem>
        <Switch label="4 or more seats" value={large} onValueChange={(value) => change({ large: value })} />
        <Switch label="Accessible seat" value={accessible} onValueChange={(value) => change({ accessible: value })} />
      </FieldGroup.Section>
      {groups.map(({ title, rooms: listed }) => (
        <FieldGroup.Section key={title} title={title || 'Study rooms'}>
          {listed.map(({ room, when }) => (
            <ListItem
              key={room.id}
              testID={'indoor-study-' + room.id}
              leading={<RowIcon name={ROW_ICONS.place} />}
              trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
              supportingText={
                <Supporting>{[when, room.room, seatText(room.seats)].filter(Boolean).join(' · ')}</Supporting>
              }
              onPress={() => c.openRoom(room.id)}
            >
              {room.name}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ))}
      {!duration && !groups.some((group) => group.rooms.length) ? (
        <FieldGroup.Section>
          <Text>No study room has all of these.</Text>
        </FieldGroup.Section>
      ) : null}
      {study.hours?.map((place) => (
        <FieldGroup.Section key={place.id} title={place.name}>
          <Text>
            {place.days.find(({ date }) => date === now.slice(0, 10))?.spans
              ? hoursText(asHours(place), new Date())
              : 'Today: ' + tidyHours(comingDays(place, now, 1)[0]?.words ?? 'Not published')}
          </Text>
          {place.part ? null : (
            <FieldGroup.SectionFooter>
              <Text>
                {comingDays(place, now)
                  .map(({ date, words }) => {
                    const day = dayText(date, now.slice(0, 10))
                    return day[0].toUpperCase() + day.slice(1) + ': ' + tidyHours(words)
                  })
                  .join('\n')}
              </Text>
            </FieldGroup.SectionFooter>
          )}
        </FieldGroup.Section>
      ))}
    </>
  )
}

/** Everything the library says of one room, and its free times day by day. */
export function StudyRoomPanel({ room, study, show }: { room: StudyRoom; study: StudyTimes; show(): void }) {
  const { times, now, status } = study
  const [chosen, choose] = useState<string>()
  const days = times ? freeDays(times, now) : []
  const day = chosen && days.includes(chosen) ? chosen : days[0]
  const free = day ? freeOn(times?.rooms[room.id], day, now) : []
  const facts = [room.power && 'Power', room.accessible && 'Accessible seat'].filter(Boolean)
  return (
    <>
      <FieldGroup.Section title={room.name}>
        <Text>{['Room ' + room.room, seatText(room.seats), ...facts].join(' · ')}</Text>
        {times ? <Text>{status(room.id).text}</Text> : null}
        <ListItem
          testID="indoor-study-book"
          leading={<RowIcon name={{ ios: 'calendar.badge.plus', android: 'event_available' }} />}
          onPress={() => visit(bookingPage(room.id))}
        >
          Book at the library
        </ListItem>
        <ListItem testID="indoor-study-show" leading={<RowIcon name={ROW_ICONS.place} />} onPress={show}>
          Show on map
        </ListItem>
      </FieldGroup.Section>
      {day ? (
        <FieldGroup.Section title="Free times">
          <Picker accessibilityLabel="Day" selectedValue={day} onValueChange={choose}>
            {days.map((date) => (
              <Picker.Item key={date} value={date} label={date === now.slice(0, 10) ? 'Today' : dayText(date)} />
            ))}
          </Picker>
          <Text>
            {free.length
              ? free.map(([from, to]) => timeText(from) + ' to ' + timeText(to)).join(', ')
              : 'No free times this day.'}
          </Text>
        </FieldGroup.Section>
      ) : null}
      {(
        [
          ['About this room', room.notes ?? []],
          ['In this room', room.has],
          ['Access', room.access],
          ['Finding it', room.directions],
        ] as const
      ).map(([title, lines]) =>
        lines.length ? (
          <FieldGroup.Section key={title} title={title}>
            {lines.map((line) => (
              <Text key={line}>{line}</Text>
            ))}
          </FieldGroup.Section>
        ) : null,
      )}
    </>
  )
}

/** How far it is to a washroom, a way out, a lift or stairs, and the rooms coloured by that. */
export function WalksPanel({ c, name }: { c: CampusController; name?: string }) {
  const { walks, avoids, tinted } = c
  const colour = tinted === 'study' ? undefined : tinted
  return (
    <>
      <FieldGroup.Section title={name ? 'Closest to ' + name : 'Closest to a room'}>
        {!name ? (
          <ListItem
            testID="indoor-walks-choose"
            leading={<RowIcon name={ROW_ICONS.search} />}
            onPress={() => c.open('search')}
            supportingText={<Supporting>For the closest washroom, way out, lift and stairs</Supporting>}
          >
            Choose a room
          </ListItem>
        ) : walks?.error ? (
          <Text>The walking distances could not be opened.</Text>
        ) : !walks ? (
          <Text>Measuring the campus…</Text>
        ) : walks.closest ? (
          walks.closest.map(({ kind, title, detail, way }) => (
            <ListItem
              key={kind}
              testID={'indoor-closest-' + kind}
              leading={<RowIcon name={targetIcons[kind]} />}
              trailing={way ? <RowIcon name={ROW_ICONS.directions} tone="muted" /> : undefined}
              supportingText={<Supporting>{detail}</Supporting>}
              onPress={way && c.goal ? () => c.walkBetween(c.goal!, way) : undefined}
            >
              {title}
            </ListItem>
          ))
        ) : (
          <Text>Directions do not reach this place. Choose a corridor or another room.</Text>
        )}
        <Switch testID="indoor-walks-steps" label={profileName.nosteps} value={avoids} onValueChange={c.setAvoids} />
      </FieldGroup.Section>
      <FieldGroup.Section title="Colour rooms by walk to">
        <Picker
          testID="indoor-walks-colour"
          accessibilityLabel="Colour rooms by walk to"
          selectedValue={colour ?? 'none'}
          onValueChange={(value: FigureTarget | 'none') => c.colourRooms(value === 'none' ? undefined : value)}
        >
          <Picker.Item value="none" label="Off" />
          {figureTargets.map((target) => (
            <Picker.Item key={target} value={target} label={statTargets[target]} />
          ))}
        </Picker>
        <ListItem
          testID="indoor-walks-figures"
          leading={<RowIcon name={ROW_ICONS.chart} />}
          trailing={<RowIcon name={ROW_ICONS.online} tone="muted" />}
          onPress={() => visit(withBase(statsFiguresUrl(colour ?? 'washroom', avoids ? 'nosteps' : 'walk')))}
        >
          Figures for the whole campus
        </ListItem>
      </FieldGroup.Section>
      <FieldGroup.Section title="How these are measured">
        <Text>{paceNote}</Text>
        <Text>{liftNote}</Text>
        <Text>{exitNote}</Text>
      </FieldGroup.Section>
    </>
  )
}
const targetIcons = {
  washroom: { ios: 'toilet', android: 'wc' },
  exit: { ios: 'door.right.hand.open', android: 'door_open' },
  lift: { ios: 'arrow.up.arrow.down.square', android: 'elevator' },
  stairs: { ios: 'figure.stairs', android: 'stairs' },
} as const

/** When a trip is walked: now, or a time on campus wherever the phone is. */
export function LeavingSection({ c }: { c: CampusController }) {
  const at = c.leaving
  const choices = at ? leavingChoices(at) : undefined
  return (
    <FieldGroup.Section title="Leaving">
      <Picker
        testID="indoor-leaving"
        accessibilityLabel="Leaving"
        selectedValue={at ? 'at' : 'now'}
        onValueChange={(value: 'now' | 'at') => c.setLeaving(value === 'at' ? nextHalfHour() : undefined)}
      >
        <Picker.Item value="now" label="Now" />
        <Picker.Item value="at" label="At a time" />
      </Picker>
      {choices ? (
        <Picker
          accessibilityLabel="Day"
          selectedValue={choices.day}
          onValueChange={(day: string) => c.setLeaving(day + 'T' + choices.time)}
        >
          {choices.days.map(({ value, label }) => (
            <Picker.Item key={value} value={value} label={label} />
          ))}
        </Picker>
      ) : null}
      {choices ? (
        <Picker
          accessibilityLabel="Time on campus"
          selectedValue={choices.time}
          onValueChange={(time: string) => c.setLeaving(choices.day + 'T' + time)}
        >
          {choices.times.map(({ value, label }) => (
            <Picker.Item key={value} value={value} label={label} />
          ))}
        </Picker>
      ) : null}
    </FieldGroup.Section>
  )
}

/** Readings for the same made-up day the web map draws. No simulated state enters directions. */
export function SimulationPanel({ c }: { c: CampusController }) {
  const { data, query } = c.simulation
  const { building, scenario, floor, view, mode, at } = liveSelection(new URLSearchParams(query))
  const choose = (change: Parameters<typeof liveQuery>[1]) => c.simulate(liveQuery(query, change))
  const all = view === 'stacked'
  const minutes = new Set([
    at,
    scenario.at,
    ...Array.from({ length: (DAY.to - DAY.from) / 30 + 1 }, (_, i) => DAY.from + 30 * i),
  ])
  return (
    <>
      <FieldGroup.Section title="Simulated day">
        <Text>All readings are made up. For room availability, use Library study rooms.</Text>
        <Picker
          accessibilityLabel="Building"
          selectedValue={building.id}
          onValueChange={(id: string) => choose({ building: id })}
        >
          {buildings.map((b) => (
            <Picker.Item key={b.id} label={b.label} value={b.id} />
          ))}
        </Picker>
        <Picker
          accessibilityLabel="Floor"
          selectedValue={all ? 'all' : floor}
          onValueChange={(id: string) =>
            choose(id === 'all' ? { look: 'stacked' } : { look: all ? '3d' : view, floor: id })
          }
        >
          <Picker.Item label="All floors" value="all" />
          {building.floors.map((f) => (
            <Picker.Item key={f} label={levelTitle(f)} value={f} />
          ))}
        </Picker>
        <Picker
          accessibilityLabel="Scenario"
          selectedValue={scenario.id}
          onValueChange={(id: string) => choose({ scenario: id })}
        >
          {scenarios.map((s) => (
            <Picker.Item key={s.id} label={s.label} value={s.id} />
          ))}
        </Picker>
        {scenario.words ? <Text>{scenario.words}</Text> : null}
        <Picker
          accessibilityLabel="Simulated time"
          selectedValue={String(at)}
          onValueChange={(minute: string) => choose({ minute })}
        >
          {[...minutes]
            .sort((a, b) => a - b)
            .map((t) => (
              <Picker.Item key={t} label={clockText(t)} value={String(t)} />
            ))}
        </Picker>
      </FieldGroup.Section>
      <FieldGroup.Section title={(all ? 'All floors' : levelTitle(floor)) + ' · ' + clockText(at) + ' (simulated)'}>
        {data ? (
          <>
            <Text>{data.busy + ' of ' + data.bookable + ' bookable rooms in use'}</Text>
            <Text>{data.people + ' people in booked rooms'}</Text>
            <Text>{'Average temperature · ' + data.average}</Text>
            <Text>{data.offline + ' of ' + data.devices + ' devices offline'}</Text>
          </>
        ) : data === null ? (
          <ListItem onPress={() => c.simulate()}>Could not load the building. Retry</ListItem>
        ) : (
          <Text>Reading the building…</Text>
        )}
      </FieldGroup.Section>
      <FieldGroup.Section title="Explore on the web">
        <Picker accessibilityLabel="Map mode" selectedValue={mode} onValueChange={(id: string) => choose({ mode: id })}>
          {liveModes.map((m) => (
            <Picker.Item key={m.id} label={m.label} value={m.id} />
          ))}
        </Picker>
        <ListItem
          testID="indoor-live-web"
          trailing={<RowIcon name={ROW_ICONS.online} />}
          onPress={() => visit(withBase(INDOOR_LIVE_PATH + '?' + query))}
        >
          Open simulation map
        </ListItem>
      </FieldGroup.Section>
    </>
  )
}
