/** The campus's lines over the open photo, worked out again as its camera or the model changes. */
import { useLayoutEffect, useMemo, useState } from 'react'
import { photoDrawOps, photoDrawUrl, type DrawnFeature } from '@/lib/photoMatching/photoDraw'
import type { Camera } from '../campusPhoto'
import type { Indoors } from '../walk/indoor.worker'
import type { CampusLines } from '../walk/lines'
import { metres } from '../walk/outdoors'
import { dropAt } from '../walk/outdoorsDrop'
import type { WalkStage } from '../walk/stage'
import { campusPhotoPaths, linePose, symbolOf, type LayersOn } from './photoLines'

/** The drawing at a weight: a small picture has its lines heavier, to be seen. */
export type LineDrawing = (emphasis: number) => string | null

export function useModelLines({
  stage,
  pose,
  outdoors,
  inside,
  indoors,
  on,
}: {
  stage?: WalkStage
  pose?: Camera
  outdoors?: CampusLines
  inside?: CampusLines
  /** The floor that the model has open. */
  indoors?: Indoors
  on: LayersOn
}): LineDrawing | undefined {
  const [made, setMade] = useState<{ pose: Camera; drawn: DrawnFeature[]; width: number; height: number }>()
  // Before the page is painted, so that a turned camera is never shown with another's lines, or without any.
  useLayoutEffect(() => {
    if (!stage || !pose || !(outdoors || inside)) return
    const small = linePose(pose)
    const [x, z] = metres.at([pose.lng, pose.lat])
    const eye: [number, number, number] = [x, pose.altitudeMeters, z]
    stage.show(indoors)
    const fov = (Math.atan(small.height / 2 / small.focalPx) * 360) / Math.PI
    const distance = stage.sight({ eye, ...pose }, small.width, small.height, fov)
    const sources = [
      ...(outdoors ? [{ lines: outdoors, lift: indoors ? -dropAt(indoors.drop, x, z) : 0 }] : []),
      ...(inside ? [{ lines: inside, lift: 0 }] : []),
    ]
    const drawn = campusPhotoPaths(sources, { eye, pose: small, distance }, on)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read off the renderer, which is no state of React's
    setMade({ pose, drawn, width: small.width, height: small.height })
  }, [stage, pose, outdoors, inside, indoors, on])
  return useMemo(() => {
    if (!made || made.pose !== pose) return
    const urls = new Map<number, string | null>()
    return (emphasis) => {
      const known = urls.get(emphasis)
      if (known !== undefined) return known
      const { drawn, width, height } = made
      const draw = photoDrawOps({
        photoWidth: width,
        photoHeight: height,
        visibility: on,
        symbolOf,
        features: drawn,
        emphasis,
        pixelPoints: Math.max(0.5, emphasis / 2),
      })
      const url = photoDrawUrl(draw)
      urls.set(emphasis, url)
      return url
    }
  }, [made, on, pose])
}
