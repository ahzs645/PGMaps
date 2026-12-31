import { useEffect, useRef, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import type { DrylandBank } from '@/lib/trees/dryland'
import { createView } from '../scene/view'
import { hudAtom, type Elevations } from '../state/trip'
import { eyeHeight } from './camera'

/** The simulator at this film time, through the camera under review. It draws
 * a separate still scene, so the drive behind the window stays where it was. */
export function SimulatorView({
  time,
  pose,
  grid,
  plants,
}: {
  time: number
  pose: PhotoPose
  grid: Elevations
  plants: DrylandBank | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const scene = useRef<ReturnType<typeof createView> | null>(null)
  const [failure, setFailure] = useState('')
  const run = useAtomValue(hudAtom, (ui) => ui.run)
  const habitat = useAtomValue(hudAtom, (ui) => ui.habitat)
  useEffect(() => {
    if (!box.current) return
    const view = createView(box.current, grid, plants, 'own', (status) => {
      if (status.failure) setFailure(status.reason ?? 'The simulator could not be drawn.')
    })
    scene.current = view
    return () => {
      scene.current = null
      view.dispose()
    }
  }, [grid, plants])
  useEffect(() => {
    const host = box.current
    if (!host) return
    let frame = 0
    const draw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame((now) =>
        scene.current?.update(
          {
            run,
            replay: time,
            settings: { camera: 'Chase', orbit: 0, pitch: 0, reduceMotion: true, habitat },
            filmed: { ...pose, eye: eyeHeight(pose, grid) },
          },
          now,
        ),
      )
    }
    const sized = new ResizeObserver(draw)
    sized.observe(host)
    draw()
    return () => {
      sized.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [time, pose, grid, plants, run, habitat])
  return (
    <div
      ref={box}
      className="ms-matched-scene absolute inset-0"
      role="img"
      aria-label="The simulator from the matched camera"
    >
      {failure && <p className="grid h-full place-items-center text-xs">{failure}</p>}
    </div>
  )
}
