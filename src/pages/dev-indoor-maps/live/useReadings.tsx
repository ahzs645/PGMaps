import { useMemo, useState, type ReactNode } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import type { StatPlace } from '../campusStatsTypes'
import { storeyName } from '../mapFloors'
import type { HeatRamp, HeatSample } from './heat'
import { heatStops, peopleSteps, stepColour, temperatureSteps } from './liveColours'
import { LiveDetail } from './LiveDetail'
import { fillsOf, numberOf, outlineOf, pressedOn } from './liveRooms'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { bookableRooms, bookingsOf, idOf, roomReading, roomsIn, temperatureOf } from './simulate'

const drawings = [
  { value: 'rooms', label: 'By room' },
  { value: 'smooth', label: 'Heatmap' },
] as const

interface Row {
  room: StatPlace
  /** Only a room that can be booked has a count. */
  people?: number
  degrees: number
}
export type Measure = 'temperature' | 'people'
/** How each reading is shown. A room that it is undefined for has none. */
const measures: Record<
  Measure,
  {
    title: string
    steps: typeof peopleSteps
    valueOf: (row: Row) => number | undefined
    text: (value: number) => string
    ramp: Pick<HeatRamp, 'blend' | 'reach'>
    /** Said under the heatmap. */
    note: string
    noun: [one: string, many: string]
    /** The rooms worth a list, the first one first. */
    listed: (rows: readonly Row[]) => Row[]
  }
> = {
  temperature: {
    title: 'Temperature (simulated)',
    steps: temperatureSteps,
    valueOf: ({ degrees }) => degrees,
    text: (value) => value.toFixed(1) + ' °C',
    ramp: { blend: 'mean', reach: 6 },
    note: 'Room readings blended into each other, through walls.',
    noun: ['room to look at', 'rooms to look at'],
    listed: (rows) =>
      rows
        .filter(({ degrees }) => degrees < 19 || degrees >= 24)
        .sort((a, b) => Math.abs(b.degrees - 21.5) - Math.abs(a.degrees - 21.5)),
  },
  people: {
    title: 'Occupancy (simulated)',
    steps: peopleSteps,
    valueOf: ({ people }) => people,
    text: String,
    ramp: { blend: 'sum', reach: 9 },
    note: 'People near each place, through walls. Each room’s people count from its middle.',
    noun: ['room in use', 'fullest rooms'],
    listed: (rows) =>
      rows
        .filter(({ people = 0 }) => people > 0)
        .sort((a, b) => b.people! - a.people!)
        .slice(0, 25),
  },
}

/** How warm the rooms are, or how full: a colour for each room, or one that runs over the floor. */
export function useReadings(
  { active, stats, building, story, floor, view, dark, at, lookAt }: LiveContext,
  measure: Measure,
  switcher: ReactNode,
): LiveMode {
  const [smooth, setSmooth] = useState(false)
  const [chosen, setChosen] = useState<StatPlace>()
  const { title, steps, valueOf, text, ramp, note, noun, listed } = measures[measure]
  const apart = view === 'stacked'
  const booked = useMemo(
    () => new Map(bookableRooms(stats, building).map((r) => [r, bookingsOf(r, story.id === 'busy')])),
    [stats, building, story],
  )
  const rows = useMemo(
    () =>
      roomsIn(stats, building).map((room): Row => {
        const bookings = booked.get(room)
        const people = bookings && (roomReading(bookings, at, story).now?.people ?? 0)
        return { room, people, degrees: temperatureOf(room, at, people, story) }
      }),
    [stats, building, booked, at, story],
  )
  const read = useMemo(
    () =>
      rows.flatMap((row) => {
        const value = valueOf(row)
        return value === undefined ? [] : [{ room: row.room, value }]
      }),
    [rows, valueOf],
  )
  const tint = useMemo(
    () => (smooth ? undefined : fillsOf(read.map(({ room, value }) => [room, stepColour(steps, value, dark)]))),
    [smooth, read, steps, dark],
  )
  const heat = useMemo(() => {
    if (!smooth) return undefined
    // Each floor has a list, so that one without a reading is drawn as empty.
    const samples = new Map<string, HeatSample[]>(building.floors.map((storey) => [storey, []]))
    for (const { room, value } of read) samples.get(room.storey)!.push({ at: room.at, value })
    return { ramp: { ...ramp, stops: heatStops(measure, dark) }, samples }
  }, [smooth, read, building, ramp, measure, dark])
  const open = rows.find(({ room }) => room === chosen)
  const picture = useMemo(
    () => (chosen && building.floors.includes(chosen.storey) ? outlineOf(chosen) : nothing),
    [chosen, building],
  )
  const here = rows.filter(({ room }) => apart || room.storey === floor)
  const list = listed(here)
  const mean = here.reduce((sum, { degrees }) => sum + degrees, 0) / (here.length || 1)
  return {
    picture: active ? picture : nothing,
    tint,
    heat,
    legend: {
      title,
      entries: heat
        ? heat.ramp.stops.map(({ label, colour }) => ({ id: 'heat-' + label, label, colour, symbol: 'area' }))
        : steps.map(({ label, ...step }) => ({
            id: measure + '-' + label,
            label,
            colour: step[dark ? 'dark' : 'light'],
            symbol: 'area',
          })),
    },
    onPress: (press) => setChosen(rows.find(({ room }) => pressedOn(press, room))?.room),
    panel: (
      <>
        {open && (
          <LiveDetail
            title={numberOf(open.room)}
            subtitle={`${open.room.name} · ${storeyName(open.room.storey)}`}
            colour={stepColour(steps, valueOf(open) ?? 0, dark)}
            facts={[
              ['Temperature', measures.temperature.text(open.degrees)],
              ...(open.people === undefined ? [] : [['People', String(open.people)] as const]),
            ]}
            onClose={() => setChosen(undefined)}
          />
        )}
        <SidebarSection className="space-y-3">
          {switcher}
          <SegmentedControl
            label="Drawn as"
            options={drawings}
            value={smooth ? 'smooth' : 'rooms'}
            onChange={(next) => setSmooth(next === 'smooth')}
          />
          {smooth && <p className="text-xs text-muted-foreground">{note}</p>}
          <StatGroup
            aria-label={title}
            variant="tiles"
            columns={2}
            items={
              measure === 'people'
                ? [
                    {
                      label: 'People',
                      value: here.reduce((sum, r) => sum + (r.people ?? 0), 0).toLocaleString('en-CA'),
                    },
                    { label: 'Rooms in use', value: here.filter((r) => r.people).length },
                  ]
                : [
                    { label: 'Average', value: text(mean) },
                    { label: 'Too warm or cold', value: list.length, tone: list.length ? 'warning' : 'default' },
                  ]
            }
          />
        </SidebarSection>
        <ListHeader count={list.length} noun={noun} />
        {list.map((row) => (
          <ResultRow
            key={idOf(row.room)}
            title={numberOf(row.room)}
            subtitle={(apart ? storeyName(row.room.storey) + ' · ' : '') + row.room.name}
            trailing={text(valueOf(row)!)}
            dotColor={stepColour(steps, valueOf(row)!, dark)}
            selected={row.room === chosen}
            onClick={() => {
              setChosen(row.room)
              lookAt({ storey: row.room.storey, points: [row.room.at] })
            }}
          />
        ))}
      </>
    ),
  }
}
