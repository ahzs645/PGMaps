import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { storeyName, type Storey } from '../mapFloors'
import { officeColour, officeName, youColour } from './liveColours'
import { LiveDetail } from './LiveDetail'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { clockText, officesIn, officeState, officeStates, type OfficeState } from './simulate'

const order: Record<OfficeState, number> = { in: 0, meeting: 1, out: 2 }

/** Who is in: numbered people who do not exist, in rooms that do. */
export function useOffices({ active, stats, building, story, at, floor, view, dark, lookAt }: LiveContext): LiveMode {
  const [only, setOnly] = useState<OfficeState>()
  const [chosen, setChosen] = useState<string>()
  const apart = view === 'stacked'
  const all = useMemo(
    () => (active ? officesIn(stats, building) : []).map((day) => ({ day, id: day.room.storey + '/' + day.room.key })),
    [active, stats, building],
  )
  const rows = useMemo(() => all.map((row) => ({ ...row, state: officeState(row.day, at, story) })), [all, at, story])
  const tint = useMemo(() => {
    const floors = new Map<Storey, Map<string, string>>()
    for (const { day, state } of rows) {
      if (only && state !== only) continue
      const fills = floors.get(day.room.storey) ?? new Map<string, string>()
      floors.set(day.room.storey, fills.set(day.room.number ?? day.room.key, officeColour(state, dark)))
    }
    return floors
  }, [rows, only, dark])
  const onFloor = rows.filter(({ day }) => apart || day.room.storey === floor)
  const here = onFloor
    .filter(({ state }) => !only || state === only)
    .sort((a, b) => order[a.state] - order[b.state] || a.day.person.localeCompare(b.day.person))
  const open = rows.find(({ id }) => id === chosen)
  const room = useMemo(() => all.find((row) => row.id === chosen)?.day.room, [all, chosen])
  const picture = useMemo(
    () =>
      room && {
        rooms: [
          { storey: room.storey, id: room.number ?? room.key, at: room.at, colour: youColour, label: room.number },
        ],
      },
    [room],
  )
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
    onPress(press) {
      if (!('point' in press)) return
      setChosen(rows.find(({ day }) => day.room.storey === press.point.storey && day.room.number === press.room)?.id)
    },
    panel: (
      <>
        {open && (
          <LiveDetail
            title={open.day.person}
            subtitle={`${open.day.room.number ?? open.day.room.name} · ${storeyName(open.day.room.storey)}`}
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
          <StatGroup
            aria-label="Offices by state"
            variant="tiles"
            columns={3}
            size="sm"
            items={officeStates.map((state) => ({
              key: state,
              label: officeName[state],
              value: onFloor.filter((row) => row.state === state).length,
              onToggle: () => setOnly(only === state ? undefined : state),
              pressed: only === state,
              toggleLabel: `Show only ${officeName[state].toLowerCase()}`,
            }))}
          />
          <p className="text-xs text-muted-foreground">
            The people are numbered and invented. They are not whoever has these offices.
          </p>
        </SidebarSection>
        <ListHeader count={here.length} noun={['office', 'offices']} />
        {here.map(({ id, day, state }) => (
          <ResultRow
            key={id}
            title={`${day.room.number ?? day.room.name} · ${day.person}`}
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
