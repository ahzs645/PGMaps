import { describe, expect, it } from 'vitest'
import type { EngineChannel } from '@/lib/engines/engineChannel'
import { createEngineSession } from '@/lib/engines/engineSession'
import { surveySource, type Crown, type Survey } from './forestScene'
import { drawSurveys, type SmartStatus, type SurveyLook } from './smartForest'

type Message = { type: string; [field: string]: unknown }

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
const profile = { reach: new Float32Array(8).fill(1.2), branches: new Float32Array(24).fill(0.9), samples: 60 }
const survey = (trees: Crown[], day = '2021-11-22'): Survey => ({
  project: 'test',
  days: [day],
  points: Int16Array.of(100, 200, 1500, 1400, 0, 0, 10, 10),
  ground: new Int16Array(201 * 201),
  trees,
})
const centre: [number, number] = [-121, 40]
const plain = surveySource(centre, 1200, survey([[0, 0, 1, 24, 8]]))
const shaped = surveySource(centre, 1200, survey([[0, 0, 1, 24, 8, profile]], '2018-09-01'))
const look = (more: Partial<SurveyLook> = {}): SurveyLook => ({
  groundCover: true,
  dots: false,
  dotDiameter: 1.25,
  ...more,
})

/** A survey map with an engine that says it takes `accepts`. */
async function open(accepts: string[]) {
  const posted: Message[] = []
  let answer: (data: unknown) => void = () => undefined
  const channel: EngineChannel = {
    post: (message) => void posted.push(message as Message),
    listen: (handler) => {
      answer = handler
      return () => undefined
    },
  }
  const session = createEngineSession(channel, { label: 'SmartImposter' })
  let shown = false
  let status: SmartStatus = { state: 'loading' }
  const surveys = drawSurveys(session, {
    pose: ({ datum }) => ({
      position: [0, -90, datum + 60] as [number, number, number],
      bearingDegrees: 0,
      pitchDegrees: -30,
      verticalFovDegrees: 58,
      rollDegrees: 0 as const,
    }),
    visible: (next) => (shown = next),
    status: (next) => (status = next),
  })
  return {
    surveys,
    posted,
    sent: (type: string) => posted.filter((message) => message.type === type),
    hello: async () => {
      answer({ type: 'pgmaps-engine-hello', accepts })
      await settled()
    },
    ready: (requestId?: number) => answer({ type: 'pgmaps-engine-ready', ...(requestId ? { requestId } : {}) }),
    now: () => ({ shown, ...status }),
  }
}
const SURVEY_BUILD = [
  'stand-components-v1',
  'stand-fields-v1',
  'crown-profiles-v1',
  'lidar-returns-v1',
  'ground-cover-v1',
]
const ROAD_BUILD = ['stand-components-v1', 'stand-fields-v1']

describe('a survey drawn by SmartImposter', () => {
  it('waits for the hello, then sends light, scene and camera, and shows only what the engine has drawn', async () => {
    const page = await open(ROAD_BUILD)
    page.surveys.update(plain, look())
    expect(page.posted).toEqual([])
    await page.hello()
    expect(page.posted.map(({ type }) => type)).toEqual(['pgmaps-environment', 'pgmaps-scene', 'pgmaps-camera'])
    // The page's own trees are lit from the northeast, 53° up: so are the engine's.
    expect(page.posted[0].sunPosition).toMatchObject({ azimuthDegrees: 53.13, elevationDegrees: 53.41 })
    expect(page.now()).toEqual({ shown: false, state: 'loading' })
    page.ready()
    expect(page.now()).toEqual({ shown: true, state: 'ready', note: null })
  })

  it('leaves measured crown shapes and LiDAR dots to the native map where the engine cannot draw them', async () => {
    const page = await open(ROAD_BUILD)
    page.surveys.update(shaped, look())
    await page.hello()
    expect(page.sent('pgmaps-scene')).toEqual([])
    expect(page.now()).toEqual({
      shown: false,
      state: 'native',
      reason: 'SmartImposter cannot draw measured crown shapes yet.',
    })
    // The plain crowns can be drawn, until the dots go on.
    page.surveys.update(plain, look())
    page.ready()
    expect(page.now().shown).toBe(true)
    page.surveys.update(plain, look({ dots: true }))
    expect(page.now()).toEqual({
      shown: false,
      state: 'native',
      reason: 'SmartImposter cannot draw the LiDAR dots yet.',
    })
    expect(page.sent('pgmaps-lidar')).toEqual([])
    // Off again: the engine still holds the scene.
    page.surveys.update(plain, look())
    expect(page.now().shown).toBe(true)
    expect(page.sent('pgmaps-scene')).toHaveLength(1)
  })

  it('says when an engine draws undergrowth nobody asked for', async () => {
    const page = await open(ROAD_BUILD)
    page.surveys.update(plain, look({ groundCover: false }))
    await page.hello()
    page.ready()
    expect(page.now()).toEqual({ shown: true, state: 'ready', note: 'With its own undergrowth, not surveyed.' })
  })

  it('gives a survey build the crowns as measured, the returns and the bare ground', async () => {
    const page = await open(SURVEY_BUILD)
    page.surveys.update(shaped, look({ groundCover: false, dots: true }))
    await page.hello()
    const scene = page.sent('pgmaps-scene')[0].scene as { trees: { profiles: Float32Array }; [field: string]: unknown }
    expect(scene.trees.profiles).toEqual(Float32Array.from([...profile.reach, ...profile.branches]))
    expect(scene.generatedGroundCover).toBe(false)
    const [dots] = page.sent('pgmaps-lidar')
    expect(dots.surveyId).toBe((scene.survey as { id: string }).id)
    // The return at the ground is not drawn; heights are absolute.
    expect(dots.positions).toEqual(Float32Array.of(1, 2, 1215))
    // Dots off keeps the scene and clears them.
    page.surveys.update(shaped, look({ groundCover: false }))
    expect(page.sent('pgmaps-scene')).toHaveLength(1)
    expect(page.sent('pgmaps-lidar').at(-1)!.positions).toHaveLength(0)
    expect(page.sent('pgmaps-camera').at(-1)).toMatchObject({ lidarDiameter: 1.25 })
  })

  it('never takes a late picture of the last survey for this one', async () => {
    const page = await open(SURVEY_BUILD)
    page.surveys.update(plain, look())
    await page.hello()
    page.surveys.update(shaped, look())
    page.ready(1)
    expect(page.now()).toEqual({ shown: false, state: 'loading' })
    page.ready(2)
    expect(page.now().shown).toBe(true)
  })
})
