/**
 * The campus model of the first-person view (`?view=walk`), with its real materials, as a still picture from a photo's
 * camera. The photo map and the matching page both compare photos with it. One renderer stays open; only its camera
 * changes, or the box it is shown in.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { resolveLight } from '@/lib/engines/conditions'
import { frameOver, photoCamera, photoFrame, type Camera } from '../campusPhoto'
import type { Storey } from '../mapFloors'
import { WALK_CONDITIONS, WALK_LIGHT } from './engines'
import type { Indoors } from './indoor.worker'
import { metres } from './outdoors'
import { createWalkStage, type WalkStage } from './stage'
import { useIndoors } from './useIndoors'
import { useWorld } from './useWorld'
import type { World } from './world'

const PLACE = { lng: -122.814, lat: 53.8925 }

export type ModelPicture = { canvas: HTMLCanvasElement; stage: WalkStage }

/** One renderer for as long as the page or pane is open, on a canvas that moves with the way of comparing. */
function usePicture(world: World | undefined) {
  const [picture, setPicture] = useState<ModelPicture | 'none'>()
  useEffect(() => {
    if (!world) return
    let made: ModelPicture | 'none' | undefined
    // After the page itself is drawn: this takes a moment.
    const frame = requestAnimationFrame(() => {
      try {
        const canvas = document.createElement('canvas')
        canvas.className = 'absolute inset-0 size-full'
        made = { canvas, stage: createWalkStage(canvas, world) }
        made.stage.light(resolveLight(WALK_CONDITIONS, { place: PLACE, today: new Date(), page: WALK_LIGHT }))
      } catch {
        // No 3D drawing here: the photo is still shown.
        made = 'none'
      }
      setPicture(made)
    })
    return () => {
      cancelAnimationFrame(frame)
      if (made && made !== 'none') made.stage.dispose()
      setPicture(undefined)
    }
  }, [world])
  return picture
}

export interface RealisticModel {
  /** Once it can show the floor that was asked for, or the outdoors. */
  picture?: ModelPicture
  indoors?: Indoors
  lines?: ReturnType<typeof useIndoors>['lines']
  /** What it waits for, or why it does not come. */
  note: string
}

/**
 * The model as someone on `floor` sees it, or someone outdoors. `lines` asks for the floor's lines too. Nothing is built
 * before it is `wanted`.
 */
export function useRealisticModel(floor: Storey | undefined, lines = false, wanted = true): RealisticModel {
  const answer = useWorld(false, wanted)
  const world = answer && 'world' in answer ? answer.world : undefined
  const picture = usePicture(world)
  const { indoors, lines: drawn, trouble } = useIndoors(wanted ? floor : undefined, lines)
  const ready = picture && picture !== 'none' && (!floor || indoors) ? picture : undefined
  const note =
    answer && 'error' in answer
      ? answer.error
      : picture === 'none'
        ? 'This browser could not start 3D drawing.'
        : (trouble ?? (ready ? '' : world ? 'Building the floor…' : 'Building the campus…'))
  return { picture: ready, indoors, lines: drawn, note }
}

export function ModelView({
  picture,
  pose,
  indoors,
  month,
}: {
  picture: ModelPicture
  pose: Camera
  indoors?: Indoors
  /** When the photo is from, 1 to 12, for what is only out for part of the year. */
  month?: number
}) {
  const host = useRef<HTMLDivElement>(null)
  // Its own size: on screen it is turned, and the box round a turned picture has another shape.
  const { width, height } = useElementSize(host, { box: 'content' })
  // The renderer's camera is upright. A bigger picture is drawn, turned by the roll, and its corners cut off.
  const frame = useMemo(() => photoCamera(photoFrame(PLACE), pose), [pose])
  const { camera } = frame
  useEffect(() => {
    host.current?.replaceChildren(picture.canvas)
  }, [picture])
  useEffect(() => {
    if (!width || !height) return
    const { stage } = picture
    const [x, z] = metres.at([pose.lng, pose.lat])
    stage.show(indoors)
    stage.season(month)
    stage.size(width, height, Math.min(window.devicePixelRatio, 2), camera.verticalFovDegrees)
    stage.draw({ eye: [x, pose.altitudeMeters, z], bearing: pose.bearing, pitch: pose.pitch })
  }, [picture, pose, camera, indoors, month, width, height])
  return <div ref={host} className="pointer-events-none absolute" style={frameOver(frame, pose.roll)} />
}
