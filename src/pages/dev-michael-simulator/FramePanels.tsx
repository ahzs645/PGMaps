import { lazy, Suspense, useEffect, useState, type RefObject } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { hudAtom, type Elevations, type Hud } from './state/trip'
import { addedAtom, bundledAtom, personalAtom } from './state/atlas'
import { FILM_DURATION } from './core/trip'
import { userPairs } from './matching/links'
import type { DrylandBank } from '@/lib/trees/dryland'
import type { TripController } from './controller'

const FrameMatch = lazy(() => import('./FrameMatch'))
const FrameLibrary = lazy(() => import('./FrameLibrary'))

type Props = {
  driver: TripController
  grid: Elevations | null
  plants: DrylandBank | null
  openFile: () => void
  video: RefObject<HTMLVideoElement | null>
}
const toolsOpen = (state: Hud) => state.panel === 'match' || state.panel === 'photos'

export function FramePanels(props: Props) {
  const open = useAtomValue(hudAtom, toolsOpen)
  return open ? <Panels {...props} /> : null
}

function Panels({ driver, grid, plants, video, openFile }: Props) {
  const ui = useAtomValue(hudAtom)
  const [links, keep] = useAtom(personalAtom)
  const [linked, setLinked] = useState<HTMLVideoElement | null>(null)
  const bundled = useAtomValue(bundledAtom)
  const added = useAtomValue(addedAtom)
  const pack = added ?? bundled
  useEffect(() => {
    if (!ui.mediaURL) return
    const movie = video.current
    const frame = requestAnimationFrame(() => setLinked(movie))
    return () => cancelAnimationFrame(frame)
  }, [video, ui.mediaURL])
  const close = () => driver.panel(null)
  const replay = (time: number) => {
    driver.map(false)
    driver.seek(time)
  }
  const scale = ui.scaleVideo ? ui.duration / FILM_DURATION : 1
  const current = ui.mediaURL && linked ? linked : pack ? { src: pack.src, videoWidth: 1280, videoHeight: 720 } : null
  const src = current?.src ?? ''

  const time = ui.frameAt ?? ui.time
  // Only suggest archive poses on their own images. A linked movie may be a different edit.
  const estimates = ui.mediaURL ? undefined : pack?.estimates
  const sampleTimes = ui.mediaURL ? undefined : pack?.times
  if (ui.video && (!ui.mediaURL || !linked))
    return (
      <DialogShell theme="dark" title="Frame map" onClose={close}>
        <p role="status">Reading the local video…</p>
        <Button variant="outline" onClick={openFile}>
          Choose video
        </Button>
      </DialogShell>
    )
  return (
    <Suspense
      fallback={
        <DialogShell theme="dark" title="Frame map" onClose={close}>
          <p role="status">Preparing the frame tools…</p>
        </DialogShell>
      }
    >
      {ui.panel === 'match' && current && grid ? (
        <FrameMatch
          key={src}
          grid={grid}
          plants={plants}
          video={current}
          time={time}
          feature={driver.frameKey}
          mediaScale={scale}
          isSampled={!!sampleTimes}
          sampleTimes={sampleTimes}
          estimates={estimates}
          onClose={close}
          onFrames={(t) => driver.frames(t)}
          onSeek={replay}
          pairs={(t) => userPairs(links, t, current.videoWidth, current.videoHeight, grid.at)}
          onPairs={(_time, points) =>
            keep(
              links.map((link) => {
                const pair = points.pairs.find((p) => p.id === link.id)
                if (!pair || link.use === 'area') return link
                return {
                  ...link,
                  x: (100 * pair.pixel[0]) / current.videoWidth,
                  y: (100 * pair.pixel[1]) / current.videoHeight,
                  use: points.off.includes(link.id) ? 'check' : 'control',
                }
              }),
            )
          }
        />
      ) : (
        <FrameLibrary
          key={src}
          grid={grid}
          time={time}
          src={src}
          scale={scale}
          sampleTimes={sampleTimes}
          estimates={estimates}
          initialKey={driver.frameKey}
          onView={driver.reviewing}
          onClose={close}
          onSeek={replay}
          onMatch={(t) => driver.frames(t, true)}
          openFile={openFile}
          save={keep}
          links={links}
        />
      )}
    </Suspense>
  )
}
