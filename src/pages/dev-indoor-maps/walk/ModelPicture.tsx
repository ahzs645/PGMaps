/**
 * The campus model of the first-person view (`?view=walk`), with its real materials, as a still picture from a photo's
 * camera. The photo map and the matching page both compare photos with it. One renderer stays open; only its camera
 * changes, or the box it is shown in.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import type { EnginePlan } from '@/lib/engines/chooseEngine'
import type { ResolvedLight } from '@/lib/engines/conditions'
import { frameOver, photoCamera, photoFrame, type Camera } from '../campusPhoto'
import type { Theatre } from '../hallFrames'
import type { Storey } from '../mapFloors'
import { createEngineStage } from './engineStage'
import type { Indoors } from './indoor.worker'
import { CAMPUS, MODEL_SETTINGS, modelLight } from './modelSettings'
import { metres } from './outdoors'
import { createWalkStage, type HungPhoto, type WalkStage } from './stage'
import { useIndoors } from './useIndoors'
import { useWorld } from './useWorld'
import type { World } from './world'

/** An engine goes on loading what it draws, so its still picture is asked for again this often, milliseconds. */
const STILL = 500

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
        made.stage.light(modelLight(MODEL_SETTINGS, undefined, new Date()))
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

/** The outdoors drawn by an engine, in a box that moves as the canvas does. */
interface EnginePicture {
  box: HTMLElement
  stage: ReturnType<typeof createEngineStage>
  /** It has drawn. Until then the other picture is what is seen. */
  drawn: boolean
}
function useEnginePicture(world: World | undefined, plan: EnginePlan | undefined) {
  const [made, setMade] = useState<EnginePicture | { trouble: string }>()
  useEffect(() => {
    if (!world?.posts || !plan?.engine) return
    const box = document.createElement('div')
    box.className = 'absolute inset-0'
    let stage: EnginePicture['stage'] | undefined
    let live = true
    // After the page itself is drawn, as the other picture.
    const frame = requestAnimationFrame(() => {
      try {
        stage = createEngineStage(plan, box, world, {
          drawn: () => live && setMade((was) => (was && 'stage' in was ? { ...was, drawn: true } : was)),
          failed: (trouble) => live && setMade({ trouble }),
        })
        setMade({ box, stage, drawn: false })
      } catch (error) {
        setMade({ trouble: error instanceof Error ? error.message : 'The engine could not start.' })
      }
    })
    return () => {
      live = false
      cancelAnimationFrame(frame)
      stage?.dispose()
      setMade(undefined)
    }
  }, [world, plan])
  return made
}

export interface RealisticModel {
  /** Once it can show the floor that was asked for, or the outdoors. */
  picture?: ModelPicture
  indoors?: Indoors
  lines?: ReturnType<typeof useIndoors>['lines']
  /** The same from an engine, where one was asked for. It has the outdoors alone. */
  engine?: EnginePicture
  /** Why there is none, though it was asked for. */
  engineTrouble?: string
  /** What it waits for, or why it does not come. */
  note: string
}

/**
 * The model as someone on `floor` sees it, or someone outdoors. `lines` asks for the floor's lines too. Nothing is built
 * before it is `wanted`. `plan` is the engine to draw the outdoors as well.
 */
export function useRealisticModel(
  floor: Storey | undefined,
  lines = false,
  wanted = true,
  plan?: EnginePlan,
): RealisticModel {
  const answer = useWorld(!!plan?.engine, wanted)
  const world = answer && 'world' in answer ? answer.world : undefined
  const picture = usePicture(world)
  const engine = useEnginePicture(world, plan)
  const { indoors, lines: drawn, trouble } = useIndoors(wanted ? floor : undefined, lines)
  const ready = picture && picture !== 'none' && (!floor || indoors) ? picture : undefined
  const note =
    answer && 'error' in answer
      ? answer.error
      : picture === 'none'
        ? 'This browser could not start 3D drawing.'
        : (trouble ?? (ready ? '' : world ? 'Building the floor…' : 'Building the campus…'))
  return {
    picture: ready,
    indoors,
    lines: drawn,
    note,
    ...(engine && ('stage' in engine ? { engine } : { engineTrouble: engine.trouble })),
  }
}

export function ModelView({
  picture,
  engine,
  pose,
  indoors,
  month,
  light,
  theatre = MODEL_SETTINGS.theatre,
  gateOpen = true,
  hung,
}: {
  picture: ModelPicture
  /** Drawn over it once it can, but for a room. */
  engine?: EnginePicture
  pose: Camera
  indoors?: Indoors
  /** When the photo is from, 1 to 12, for what is only out for part of the year. */
  month?: number
  light: ResolvedLight
  /** Whether the lecture theatre's seats show, and their tables open. */
  theatre?: Theatre
  /** Whether the folding gates are open. */
  gateOpen?: boolean
  /** Photos that hang in it. An engine does not have them. */
  hung?: readonly HungPhoto[]
}) {
  const host = useRef<HTMLDivElement>(null)
  // Its own size: on screen it is turned, and the box round a turned picture has another shape.
  const { width, height } = useElementSize(host, { box: 'content' })
  // The renderer's camera is upright. A bigger picture is drawn, turned by the roll, and its corners cut off.
  const frame = useMemo(() => photoCamera(photoFrame(CAMPUS), pose), [pose])
  const { camera } = frame
  const over = indoors ? undefined : engine
  useEffect(() => {
    host.current?.replaceChildren(picture.canvas, ...(over ? [over.box] : []))
    over?.box.classList.toggle('opacity-0', !over.drawn)
  }, [picture, over])
  useEffect(() => picture.stage.light(light), [picture, light])
  const [pictures, setPictures] = useState(0)
  useEffect(() => {
    if (!hung) return
    const { stage } = picture
    stage.hang(hung, () => setPictures((count) => count + 1))
    return () => stage.hang([], () => undefined)
  }, [picture, hung])
  const engineStage = over?.stage
  useEffect(() => engineStage?.light(light), [engineStage, light])
  useEffect(() => {
    if (!width || !height) return
    const { stage } = picture
    const [x, z] = metres.at([pose.lng, pose.lat])
    const looking = { eye: [x, pose.altitudeMeters, z], bearing: pose.bearing, pitch: pose.pitch } as const
    stage.show(indoors)
    stage.theatre(theatre)
    stage.gates(gateOpen ? 1 : 0)
    stage.season(month)
    stage.size(width, height, Math.min(window.devicePixelRatio, 2), camera.verticalFovDegrees)
    stage.draw({ ...looking, eye: [...looking.eye] })
    if (!engineStage) return
    const draw = () => engineStage.draw({ ...looking, eye: [...looking.eye] }, camera.verticalFovDegrees)
    draw()
    const timer = window.setInterval(draw, STILL)
    return () => window.clearInterval(timer)
  }, [picture, engineStage, pose, camera, indoors, month, light, theatre, gateOpen, width, height, hung, pictures])
  return <div ref={host} className="pointer-events-none absolute" style={frameOver(frame, pose.roll)} />
}
