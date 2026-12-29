import { useMemo, useState } from 'react'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { SidebarSection } from '@/components/ui/map-panels'
import { closestRoom } from '../campusStatsView'
import { storeyName } from '../mapFloors'
import { CameraWall } from './CameraWall'
import { deviceColour, offline } from './liveColours'
import type { LiveMark } from './livePaint'
import { nothing, type LiveContext, type LiveMode } from './modes'
import { devicesOf, facingOf, FIELD_OF_VIEW, witness } from './simulate'

/** Made-up cameras in the hallways, with a picture of the floor's own drawing from each. */
export function useCameras({ active, campus, stats, building, story, at, floor, view, lookAt }: LiveContext): LiveMode {
  const [picked, setPicked] = useState<string>()
  const cameras = useMemo(
    () =>
      active
        ? building.floors.flatMap((storey) => devicesOf(stats, storey, at, story).filter((d) => d.kind === 'camera'))
        : [],
    [active, stats, building, at, story],
  )
  const apart = view === 'stacked'
  const mine = useMemo(() => cameras.find((c) => c.id === picked), [cameras, picked])
  // With the floors apart, the pictures are those of the chosen camera's floor.
  const storey = apart ? (mine?.storey ?? building.start) : floor
  const here = useMemo(() => cameras.filter((c) => c.storey === storey), [cameras, storey])
  const chosen = useMemo(
    () => here.find((c) => c.id === picked) ?? witness(here, story) ?? here.find((c) => c.online) ?? here[0],
    [here, picked, story],
  )
  const id = chosen?.id
  const picture = useMemo(
    () => ({
      marks: cameras.map(
        (camera): LiveMark => ({
          id: camera.id,
          storey: camera.storey,
          at: camera.at,
          icon: 'camera',
          colour: camera.online ? deviceColour.camera : offline,
          chosen: camera === chosen,
          label: camera === chosen ? camera.name : undefined,
          view:
            camera.online && camera.sight
              ? { facing: facingOf(camera.sight), angle: FIELD_OF_VIEW, reach: Math.min(13, building.reach / 2) }
              : undefined,
        }),
      ),
    }),
    [cameras, chosen, building],
  )
  const nearby = chosen && closestRoom(stats.rooms, storey, chosen.at)?.number
  return {
    picture: active ? picture : nothing,
    legend: {
      title: 'Cameras (simulated)',
      entries: [
        { id: 'camera-on', label: 'Working', colour: deviceColour.camera, symbol: 'point' },
        { id: 'camera-off', label: 'No picture', colour: offline, symbol: 'point' },
      ],
    },
    onPress: (press) => 'mark' in press && setPicked(press.mark),
    panel: (
      <>
        <SidebarSection
          title={chosen ? chosen.name : 'No cameras on this floor'}
          subtitle={chosen && [storeyName(storey), nearby && 'near ' + nearby].filter(Boolean).join(' · ')}
          className="space-y-3"
        >
          {active && chosen && (
            <CameraWall
              key={storey}
              campus={campus}
              storey={storey}
              cameras={here}
              chosen={id}
              at={at}
              story={story}
              onChoose={setPicked}
            />
          )}
          <p className="text-xs text-muted-foreground">
            Drawn from our floor plan. No real camera is behind these pictures, and UNBC’s are not mapped here.
          </p>
        </SidebarSection>
        <ListHeader count={here.length} noun={['camera', 'cameras']} />
        {here.map((camera) => (
          <ResultRow
            key={camera.id}
            title={camera.name}
            subtitle={camera.online ? 'Working' : 'No picture'}
            dotColor={camera.online ? deviceColour.camera : offline}
            selected={camera.id === id}
            onClick={() => {
              setPicked(camera.id)
              if (camera.sight) lookAt({ storey, points: [camera.sight.from, camera.sight.to] })
            }}
          />
        ))}
      </>
    ),
  }
}
