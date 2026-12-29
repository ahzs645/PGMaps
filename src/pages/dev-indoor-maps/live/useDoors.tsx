import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { Floor } from '../campus'
import { mainOpenings, openingAt } from '../doorOpenings'
import { storeyName, type Storey } from '../mapFloors'
import { floorAtom } from '../state/web'
import { doorColour, doorName } from './liveColours'
import { LiveDetail } from './LiveDetail'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { during } from './scenario'
import { doorReading, doorStates, forcedDoor, type DoorStatus } from './simulate'
import { useDoorPlaces } from './useDoorPlaces'

const idle = notAsked<never, Error>('indoor-maps:live-doors-idle')
const choices = doorStates.map((value) => ({ value, label: doorName[value] }))

/** Every door of a building, open, closed or locked. */
export function useDoors({ active, stats, building, story, at, floor, view, lookAt }: LiveContext): LiveMode {
  const { doors: places, error } = useDoorPlaces(active, stats, building)
  const main = building.venue === 'main'
  const drawing = useRead(active && main ? floorAtom(floor as Floor) : idle).data
  const [set, setStates] = useState<ReadonlyMap<string, DoorStatus>>(new Map())
  const [only, setOnly] = useState<DoorStatus>()
  const [chosen, setChosen] = useState<string>()
  const apart = view === 'stacked'
  const forced = useMemo(() => forcedDoor(places ?? [], story), [places, story])
  const all = useMemo(
    () =>
      (places ?? []).map((door) => {
        const reading = doorReading(door, at, story, forced)
        return { ...door, reading, status: set.get(door.key) ?? reading.status }
      }),
    [places, at, story, forced, set],
  )
  const alarmed = during(story, at) ? forced : undefined
  const here = useMemo(() => (apart ? all : all.filter((door) => door.storey === floor)), [all, apart, floor])
  const openings = useMemo(() => (drawing ? mainOpenings(drawing) : []), [drawing])
  const leaves = useMemo(
    () =>
      new Map(
        (places ?? [])
          .filter((d) => d.storey === floor)
          .map((d) => [d.key, d.opening ?? openingAt(openings, d.at, 1.4)]),
      ),
    [places, floor, openings],
  )
  const picture = useMemo(
    () => ({
      doors: here
        .filter(({ status }) => !only || status === only)
        .map(({ key, storey, at, status }) => ({
          id: key,
          storey,
          at,
          opening: leaves.get(key),
          colour: doorColour[status],
          chosen: key === chosen || key === alarmed,
        })),
    }),
    [here, only, chosen, alarmed, leaves],
  )
  const door = all.find(({ key }) => key === chosen)
  const entrances = here.filter(({ outside, status }) => outside && (!only || status === only))
  const count = (state: DoorStatus) => here.filter(({ status }) => status === state).length
  const where = (storey: Storey) => (apart ? storeyName(storey) + ' · ' : '')
  return {
    picture: active ? picture : nothing,
    legend: {
      title: 'Doors (simulated)',
      entries: doorStates.map((state) => ({
        id: 'door-' + state,
        label: doorName[state],
        colour: doorColour[state],
        symbol: 'point',
      })),
    },
    onPress: (press) => setChosen('door' in press ? press.door : undefined),
    panel: (
      <>
        {door && (
          <LiveDetail
            title={door.label}
            subtitle={storeyName(door.storey)}
            colour={doorColour[door.status]}
            facts={[
              ['Lock', door.reading.lock],
              ...(door.reading.battery === undefined ? [] : [['Battery', door.reading.battery + ' %'] as const]),
              ['Last inspected', door.reading.checked + ' days ago'],
            ]}
            onClose={() => setChosen(undefined)}
          >
            <SegmentedControl
              label="Door"
              options={choices}
              value={door.status}
              onChange={(status) => setStates((now) => new Map(now).set(door.key, status))}
            />
          </LiveDetail>
        )}
        <SidebarSection>
          {error ? (
            <InlineAlert tone="warning">{error}</InlineAlert>
          ) : (
            <StatGroup
              aria-label="Doors by state"
              variant="tiles"
              columns={3}
              size="sm"
              items={doorStates.map((state) => ({
                key: state,
                label: doorName[state],
                value: places ? count(state) : '',
                loading: !places,
                onToggle: () => setOnly(only === state ? undefined : state),
                pressed: only === state,
                toggleLabel: `Show only ${doorName[state].toLowerCase()} doors`,
              }))}
            />
          )}
        </SidebarSection>
        <ListHeader count={entrances.length} noun={['outside door', 'outside doors']} />
        {entrances.map(({ key, label, storey, status, at }) => (
          <ResultRow
            key={key}
            title={label}
            subtitle={where(storey) + doorName[status] + (key === alarmed ? ' · forced' : '')}
            dotColor={doorColour[status]}
            selected={key === chosen}
            onClick={() => {
              setChosen(key)
              lookAt({ storey, points: [at] })
            }}
          />
        ))}
      </>
    ),
  }
}
