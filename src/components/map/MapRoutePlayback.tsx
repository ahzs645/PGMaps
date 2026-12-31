import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { routePosition } from './routePosition'

export type RoutePlayback = {
  id: string
  path: { lng: number; lat: number }[]
  label: string
  distanceKm: number
  formatDistance: (km: number) => string
}
const frames = 240

/** Only the marker and scrubber render on a playback tick. Keep the map sources stable. */
export function MapRoutePlayback({ route, host }: { route: RoutePlayback; host: HTMLElement }) {
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const at = useMemo(() => routePosition(route.path), [route.path])
  const point = at(frame / frames)
  return (
    <>
      {frame > 0 && frame < frames && (
        <MapMarker longitude={point.lng} latitude={point.lat} className="pointer-events-none">
          <MarkerContent>
            <span
              className="block size-4 rounded-full border-[3px] border-white bg-slate-950 shadow-md ring-2 ring-slate-950/60"
              role="img"
              aria-label={route.label}
            />
          </MarkerContent>
        </MapMarker>
      )}
      {createPortal(
        <PlaybackControls
          frame={frame}
          frameCount={frames + 1}
          intervalMs={50}
          loop={false}
          label={route.label}
          playing={playing}
          onPlayingChange={setPlaying}
          onFrameChange={setFrame}
          frameLabel={
            route.formatDistance((route.distanceKm * frame) / frames) + ' / ' + route.formatDistance(route.distanceKm)
          }
        />,
        host,
      )}
    </>
  )
}
