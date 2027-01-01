import { useMemo, useState, type ReactNode } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { closestRoom } from '../campusStatsView'
import { storeyName } from '../mapFloors'
import { CameraWall } from './CameraWall'
import { deviceColour, deviceName, offline } from './liveColours'
import { LiveDetail } from './LiveDetail'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { devicesOf, viewOf, type DeviceKind } from './simulate'

const kinds: DeviceKind[] = ['sensor', 'access-point', 'camera', 'screen']

/** The devices of a building, and which of them are not answering. */
export function useDevices(
  { active, campus, stats, building, story, floor, view, at, lookAt }: LiveContext,
  switcher: ReactNode,
): LiveMode {
  const [off, setOff] = useState<ReadonlySet<DeviceKind>>(new Set())
  const [chosen, setChosen] = useState<string>()
  const apart = view === 'stacked'
  const devices = useMemo(
    () => (active ? building.floors.flatMap((storey) => devicesOf(stats, storey, at, story)) : []),
    [active, stats, building, at, story],
  )
  const here = devices.filter((d) => apart || d.storey === floor)
  const silent = here.filter((d) => !d.online)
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
        view: viewOf(d, building),
      })),
      arcs: shown.flatMap((d) => {
        const point = off.has('access-point') ? undefined : devices.find(({ id }) => id === d.via)
        return point ? [{ from: d, to: point.at, colour: deviceColour['access-point'] }] : []
      }),
    }
  }, [devices, off, chosen, building])
  function toggle(kind: DeviceKind) {
    const next = new Set(off)
    if (!next.delete(kind)) next.add(kind)
    setOff(next)
  }
  return {
    picture: active ? picture : nothing,
    legend: {
      title: 'Devices (simulated)',
      entries: [
        ...kinds
          .filter((kind) => !off.has(kind))
          .map((kind) => ({
            id: 'device-' + kind,
            label: deviceName[kind][0],
            colour: deviceColour[kind],
            symbol: 'point' as const,
          })),
        { id: 'device-off', label: 'Not answering', colour: offline, symbol: 'point' },
      ],
    },
    onPress: (press) => setChosen('mark' in press ? press.mark : undefined),
    panel: (
      <>
        {device && (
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
        <SidebarSection className="space-y-3">
          {switcher}
          <div className="grid grid-cols-2 gap-2">
            {kinds.map((kind) => (
              <ToggleRow
                key={kind}
                layout="tile"
                tone="primary"
                active={!off.has(kind)}
                label={deviceName[kind][1]}
                trailing={here.filter((d) => d.kind === kind).length}
                onClick={() => toggle(kind)}
              />
            ))}
          </div>
        </SidebarSection>
        <ListHeader count={silent.length} noun={['device not answering', 'devices not answering']} />
        {silent.map((d) => (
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
    ),
  }
}
