import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { storeyName } from '../mapFloors'
import { officeColour, officeName } from './liveColours'
import { LiveDetail } from './LiveDetail'
import { fillsOf, numberOf, outlineOf, pressedOn } from './liveRooms'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { clockText } from './day'
import { idOf, officesIn, officeState, officeStates, type OfficeState } from './simulate'
import { StateTiles } from './StateTiles'

const order: Record<OfficeState, number> = { in: 0, meeting: 1, out: 2 }

/** Who is in: numbered people who do not exist, in rooms that do. */
export function useOffices({ active, stats, building, story, at, floor, view, dark, lookAt }: LiveContext): LiveMode {
  const [only, setOnly] = useState<OfficeState>()
  const [chosen, setChosen] = useState<string>()
  const apart = view === 'stacked'
  const all = useMemo(
    () => (active ? officesIn(stats, building) : []).map((day) => ({ day, id: idOf(day.room) })),
    [active, stats, building],
  )
  const rows = useMemo(() => all.map((row) => ({ ...row, state: officeState(row.day, at, story) })), [all, at, story])
  const tint = useMemo(
    () =>
      fillsOf(
        rows.flatMap(({ day, state }) =>
          only && state !== only ? [] : [[day.room, officeColour(state, dark)] as const],
        ),
      ),
    [rows, only, dark],
  )
  const onFloor = rows.filter(({ day }) => apart || day.room.storey === floor)
  const here = onFloor
    .filter(({ state }) => !only || state === only)
    .sort((a, b) => order[a.state] - order[b.state] || a.day.person.localeCompare(b.day.person))
  const open = rows.find(({ id }) => id === chosen)
  const room = useMemo(() => all.find((row) => row.id === chosen)?.day.room, [all, chosen])
  const picture = useMemo(() => room && outlineOf(room), [room])
  return {
    picture: (active && picture) || nothing,
    tint,
    legend: {
      title: 'Offices (simulated)',
      entries: officeStates.map((state) => ({
        id: 'office-' + state,
        label: officeName[state],
        colour: officeColour(state, dark),
        symbol: 'area',
      })),
    },
    onPress: (press) => setChosen(rows.find(({ day }) => pressedOn(press, day.room))?.id),
    panel: (
      <>
        {open && (
          <LiveDetail
            title={open.day.person}
            subtitle={`${numberOf(open.day.room)} · ${storeyName(open.day.room.storey)}`}
            colour={officeColour(open.state, dark)}
            facts={[
              ['Now', officeName[open.state]],
              ['Here today', open.day.here ? open.day.here.map(clockText).join(' to ') : 'No'],
              ...(open.day.here
                ? open.day.meetings.map((span, i) => [`Meeting ${i + 1}`, span.map(clockText).join(' to ')] as const)
                : []),
            ]}
            onClose={() => setChosen(undefined)}
          />
        )}
        <SidebarSection className="space-y-3">
          <StateTiles
            label="Offices by state"
            states={officeStates}
            name={officeName}
            count={(state) => onFloor.filter((row) => row.state === state).length}
            only={only}
            onOnly={setOnly}
            showOnly={(name) => `Show only ${name}`}
          />
          <p className="text-xs text-muted-foreground">
            The people are numbered and invented. They are not whoever has these offices.
          </p>
        </SidebarSection>
        <ListHeader count={here.length} noun={['office', 'offices']} />
        {here.map(({ id, day, state }) => (
          <ResultRow
            key={id}
            title={`${numberOf(day.room)} · ${day.person}`}
            subtitle={(apart ? storeyName(day.room.storey) + ' · ' : '') + officeName[state]}
            dotColor={officeColour(state, dark)}
            selected={id === chosen}
            onClick={() => {
              setChosen(id)
              lookAt({ storey: day.room.storey, points: [day.room.at] })
            }}
          />
        ))}
      </>
    ),
  }
}
