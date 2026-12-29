import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { ToggleRow } from '@/components/ui/toggle-row'
import { closestRoom } from '../campusStatsView'
import { storeyName, type Storey } from '../mapFloors'
import type { StatPlace } from '../campusStatsTypes'
import {
  deviceColour,
  deviceName,
  heatStops,
  offline,
  peopleSteps,
  stepColour,
  temperatureSteps,
  youColour,
} from './liveColours'
import { LiveDetail } from './LiveDetail'
import { CameraWall } from './CameraWall'
import type { HeatSample } from './heat'
import type { LiveContext, LiveMode } from './modes'
import { nothing } from './modes'
import {
  bookableRooms,
  bookingsOf,
  devicesOf,
  facingOf,
  FIELD_OF_VIEW,
  roomReading,
  roomsIn,
  temperatureOf,
  type DeviceKind,
} from './simulate'

const layers = [
  { value: 'temperature', label: 'Temperature' },
  { value: 'people', label: 'Occupancy' },
  { value: 'devices', label: 'Devices' },
] as const
const drawings = [
  { value: 'rooms', label: 'By room' },
  { value: 'smooth', label: 'Heatmap' },
] as const
type Layer = (typeof layers)[number]['value']
const kinds: DeviceKind[] = ['sensor', 'access-point', 'camera', 'screen']

/** What building systems would say: how warm the rooms are, how full, and which devices are working. */
export function useBuilding({
  active,
  campus,
  stats,
  building,
  story,
  floor,
  view,
  dark,
  at,
  lookAt,
}: LiveContext): LiveMode {
  const [smooth, setSmooth] = useState(false)
  const [layer, setLayer] = useState<Layer>('temperature')
  const [off, setOff] = useState<ReadonlySet<DeviceKind>>(new Set())
  const [chosen, setChosen] = useState<string>()
  const [room, setRoom] = useState<StatPlace>()
  const apart = view === 'stacked'
  const booked = useMemo(
    () => new Map(bookableRooms(stats, building).map((r) => [r, bookingsOf(r, story.id === 'busy')])),
    [stats, building, story],
  )
  const rows = useMemo(
    () =>
      roomsIn(stats, building).map((r) => {
        const bookings = booked.get(r)
        const people = bookings && (roomReading(bookings, at, story).now?.people ?? 0)
        return { room: r, people, degrees: temperatureOf(r, at, people, story) }
      }),
    [stats, building, booked, at, story],
  )
  const tint = useMemo(() => {
    if (layer === 'devices' || smooth) return undefined
    const floors = new Map<Storey, Map<string, string>>()
    for (const { room, people, degrees } of rows) {
      if (layer === 'people' && people === undefined) continue
      const colour =
        layer === 'people' ? stepColour(peopleSteps, people!, dark) : stepColour(temperatureSteps, degrees, dark)
      const fills = floors.get(room.storey) ?? new Map<string, string>()
      floors.set(room.storey, fills.set(room.number ?? room.key, colour))
    }
    return floors
  }, [layer, smooth, rows, dark])
  const heat = useMemo(() => {
    if (layer === 'devices' || !smooth) return undefined
    const samples = new Map<string, HeatSample[]>()
    for (const { room, people, degrees } of rows) {
      const value = layer === 'people' ? people : degrees
      const list = samples.get(room.storey) ?? []
      samples.set(room.storey, list)
      if (value !== undefined) list.push({ at: room.at, value })
    }
    const people = layer === 'people'
    const ramp = {
      stops: heatStops(people ? 'people' : 'temperature', dark),
      blend: people ? ('sum' as const) : ('mean' as const),
      reach: people ? 9 : 6,
    }
    return { ramp, samples }
  }, [layer, smooth, rows, dark])
  const devices = useMemo(
    () =>
      active && layer === 'devices' ? building.floors.flatMap((storey) => devicesOf(stats, storey, at, story)) : [],
    [active, layer, stats, building, at, story],
  )
  const here = devices.filter((d) => apart || d.storey === floor)
  const device = devices.find(({ id }) => id === chosen)
  const picture = useMemo(() => {
    const shown = devices.filter(({ kind }) => !off.has(kind))
    return {
      marks: shown.map((d) => ({
        id: d.id,
        storey: d.storey,
        at: d.at,
        icon: d.kind,
        colour: d.online ? deviceColour[d.kind] : offline,
        chosen: d.id === chosen,
        view:
          d.sight && d.online
            ? { facing: facingOf(d.sight), angle: FIELD_OF_VIEW, reach: Math.min(13, building.reach / 2) }
            : undefined,
      })),
      arcs: shown.flatMap((d) => {
        const point = off.has('access-point') ? undefined : devices.find(({ id }) => id === d.via)
        return point ? [{ from: d, to: point.at, colour: deviceColour['access-point'] }] : []
      }),
    }
  }, [devices, off, chosen, building])
  const reading = room && rows.find((r) => r.room === room)
  const mark = useMemo(
    () =>
      reading && {
        rooms: [
          {
            storey: reading.room.storey,
            id: reading.room.number ?? reading.room.key,
            at: reading.room.at,
            colour: youColour,
            label: reading.room.number,
          },
        ],
      },
    [reading],
  )
  const onFloor = rows.filter(({ room }) => apart || room.storey === floor)
  const odd = onFloor
    .filter(({ degrees }) => degrees < 19 || degrees >= 24)
    .sort((a, b) => Math.abs(b.degrees - 21.5) - Math.abs(a.degrees - 21.5))
  const full = onFloor
    .filter(({ people = 0 }) => people > 0)
    .sort((a, b) => b.people! - a.people!)
    .slice(0, 25)
  const steps = layer === 'people' ? peopleSteps : temperatureSteps
  const mean = onFloor.reduce((sum, r) => sum + r.degrees, 0) / (onFloor.length || 1)
  const show = (next: StatPlace) => {
    setRoom(next)
    lookAt({ storey: next.storey, points: [next.at] })
  }
  const list = layer === 'people' ? full : odd
  return {
    picture: !active ? nothing : layer === 'devices' ? picture : (mark ?? nothing),
    tint,
    heat,
    legend: {
      title:
        layer === 'devices'
          ? 'Devices (simulated)'
          : layer === 'people'
            ? 'Occupancy (simulated)'
            : 'Temperature (simulated)',
      entries:
        layer === 'devices'
          ? [
              ...kinds
                .filter((kind) => !off.has(kind))
                .map((kind) => ({
                  id: 'device-' + kind,
                  label: deviceName[kind][0],
                  colour: deviceColour[kind],
                  symbol: 'point' as const,
                })),
              { id: 'device-off', label: 'Not answering', colour: offline, symbol: 'point' },
            ]
          : heat
            ? heat.ramp.stops.map(({ label, colour }) => ({
                id: 'heat-' + label,
                label,
                colour,
                symbol: 'area' as const,
              }))
            : steps.map((step) => ({
                id: layer + '-' + step.label,
                label: step.label,
                colour: step[dark ? 'dark' : 'light'],
                symbol: 'area',
              })),
    },
    onPress(press) {
      if ('mark' in press) return layer === 'devices' ? setChosen(press.mark) : undefined
      if (!('point' in press)) return
      setChosen(undefined)
      setRoom(
        layer === 'devices'
          ? undefined
          : rows.find(({ room }) => room.storey === press.point.storey && room.number === press.room)?.room,
      )
    },
    panel: (
      <>
        {layer === 'devices' && device && (
          <LiveDetail
            title={device.name}
            subtitle={`${storeyName(device.storey)} · near ${closestRoom(stats.rooms, device.storey, device.at)?.number ?? 'a hallway'}`}
            colour={device.online ? deviceColour[device.kind] : offline}
            facts={[['State', device.online ? 'Working' : 'Not answering'], ...(device.online ? device.facts : [])]}
            onClose={() => setChosen(undefined)}
          >
            {device.kind === 'camera' && (
              <CameraWall
                campus={campus}
                storey={device.storey}
                cameras={[device]}
                chosen={device.id}
                at={at}
                story={story}
              />
            )}
          </LiveDetail>
        )}
        {layer !== 'devices' && reading && (
          <LiveDetail
            title={reading.room.number ?? reading.room.name}
            subtitle={`${reading.room.name} · ${storeyName(reading.room.storey)}`}
            colour={stepColour(steps, layer === 'people' ? (reading.people ?? 0) : reading.degrees, dark)}
            facts={[
              ['Temperature', reading.degrees.toFixed(1) + ' °C'],
              ...(reading.people === undefined ? [] : [['People', String(reading.people)] as const]),
            ]}
            onClose={() => setRoom(undefined)}
          />
        )}
        <SidebarSection className="space-y-3">
          <SegmentedControl label="Building layer" options={layers} value={layer} onChange={setLayer} />
          {layer !== 'devices' && (
            <>
              <SegmentedControl
                label="Drawn as"
                options={drawings}
                value={smooth ? 'smooth' : 'rooms'}
                onChange={(next) => setSmooth(next === 'smooth')}
              />
              {smooth && (
                <p className="text-xs text-muted-foreground">
                  {layer === 'people'
                    ? 'People near each place, through walls. Each room’s people count from its middle.'
                    : 'Room readings blended into each other, through walls.'}
                </p>
              )}
            </>
          )}
          {layer === 'devices' ? (
            <div className="grid grid-cols-2 gap-2">
              {kinds.map((kind) => {
                const all = here.filter((d) => d.kind === kind)
                return (
                  <ToggleRow
                    key={kind}
                    layout="tile"
                    tone="primary"
                    active={!off.has(kind)}
                    label={deviceName[kind][1]}
                    trailing={all.length}
                    onClick={() => {
                      const next = new Set(off)
                      if (!next.delete(kind)) next.add(kind)
                      setOff(next)
                    }}
                  />
                )
              })}
            </div>
          ) : layer === 'people' ? (
            <StatGroup
              aria-label="Occupancy"
              variant="tiles"
              columns={2}
              items={[
                {
                  label: 'People',
                  value: onFloor.reduce((sum, r) => sum + (r.people ?? 0), 0).toLocaleString('en-CA'),
                },
                { label: 'Rooms in use', value: onFloor.filter((r) => r.people).length },
              ]}
            />
          ) : (
            <StatGroup
              aria-label="Temperature"
              variant="tiles"
              columns={2}
              items={[
                { label: 'Average', value: mean.toFixed(1) + ' °C' },
                { label: 'Too warm or cold', value: odd.length, tone: odd.length ? 'warning' : 'default' },
              ]}
            />
          )}
        </SidebarSection>
        {layer === 'devices' ? (
          <>
            <ListHeader
              count={here.filter((d) => !d.online).length}
              noun={['device not answering', 'devices not answering']}
            />
            {here
              .filter((d) => !d.online)
              .map((d) => (
                <ResultRow
                  key={d.id}
                  title={d.name}
                  subtitle={storeyName(d.storey)}
                  dotColor={offline}
                  selected={d.id === chosen}
                  onClick={() => {
                    setChosen(d.id)
                    lookAt({ storey: d.storey, points: [d.at] })
                  }}
                />
              ))}
          </>
        ) : (
          <>
            <ListHeader
              count={list.length}
              noun={layer === 'people' ? ['room in use', 'fullest rooms'] : ['room to look at', 'rooms to look at']}
            />
            {list.map(({ room: r, degrees, people }) => (
              <ResultRow
                key={r.storey + r.key}
                title={r.number ?? r.name}
                subtitle={(apart ? storeyName(r.storey) + ' · ' : '') + r.name}
                trailing={layer === 'people' ? people : degrees.toFixed(1) + ' °C'}
                dotColor={stepColour(steps, layer === 'people' ? people! : degrees, dark)}
                selected={r === room}
                onClick={() => show(r)}
              />
            ))}
          </>
        )}
      </>
    ),
  }
}
