import { returnVertices } from '@/lib/geo/returnVertices'
import type { CrownProfile } from './crownProfile'
import { type SentinelPair } from './sentinel'
import { localFrame, type Position } from '@/lib/geo/sceneCamera'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import { buildLiveScene, type LiveScenePackage } from '@/lib/engines/liveScene'
import type { PackageSpeciesId } from '@/lib/engines/packageSpecies'
import type { SceneCamera } from '@/lib/engines/sceneCamera'
import type { TreeStem } from '@/lib/trees/treeModel'
import { treesWith, type TreeRecord, type TreeSet } from '@/lib/trees/treeRecord'
import { crownTrees } from './crownRecords'
import { simulateStand, type ForestScenario } from './forestSimulation'

export type ForestRenderer = 'native' | 'smartimposter'
export type ForestView = { renderer: ForestRenderer; groundCover: boolean; scenario?: ForestScenario }

export type Crown = [east: number, north: number, base: number, height: number, width: number, profile?: CrownProfile]
export type Survey = {
  project: string
  days: readonly string[]
  points: Int16Array
  ground: Int16Array
  trees: Crown[]
}
/** One dated survey as an engine is given it. */
export type SurveySource = {
  centre: Position
  /** Absolute elevation represented by zero in the native map. */
  datum: number
  survey: Survey & { id: string }
  /** The survey's own trees, with a scenario's deaths and narrowed crowns laid over as a rule's. */
  trees: TreeSet
  drawAs: (tree: TreeRecord, i: number) => { species: PackageSpeciesId }
  /** Whether a living tree has a measured crown shape. */
  measuredCrowns: boolean
}
export const dotColor: [number, number, number] = [62, 232, 255]
export const returnMinimum = 0.5

/** XYZ in scene v1 metres. Do not fit measurements to the nearest canopy or rendered DEM. */
export function measuredPositions(points: Int16Array, datum: number) {
  if (points.length % 4) throw new Error('Incomplete LiDAR return')
  const values = new Float32Array((points.length / 4) * 3)
  let n = 0
  for (let i = 0; i < points.length; i += 4) {
    if (points[i + 3] < returnMinimum * 100) continue
    values[n++] = points[i] / 100
    values[n++] = points[i + 1] / 100
    values[n++] = datum + points[i + 2] / 100
  }
  return values.slice(0, n)
}

export function treeReturns(
  points: Int16Array,
  unit: number,
  color?: (index: number, height: number) => typeof dotColor,
) {
  return returnVertices(points, unit, (height, _x, _y, index) =>
    height < returnMinimum ? null : (color?.(index, height) ?? dotColor),
  )
}

export function crownStand(
  centre: Position,
  crowns: Crown[],
  scenario?: ForestScenario,
  bare = false,
  plan = false,
  evidence?: SentinelPair,
) {
  const frame = localFrame(centre)
  const stems = crowns.map(([x, y, z, height, width, profile]): TreeStem => {
    const { lng, lat } = frame.point(x, y)
    const hash = Math.abs(Math.floor(x * 59 + y * 177.31))
    const variant = hash % 4
    return {
      ...(profile && !bare ? { profile } : {}),
      lng,
      lat,
      elevationMeters: z,
      heightMeters: height,
      slenderness: plan && bare ? 0.015 : width / height,
      // These are illustrative conifer drawings. The survey does not identify species.
      species: 'pine',
      drawing: bare ? 'snag' : ['pine', 'spruce', 'fir'][variant % 3],
      variant,
      tone: (hash % 97) / 96,
    }
  })
  return simulateStand(stems, scenario, evidence)
}

/** A drawing of ours as an engine's species: it has one interior spruce. */
const engineSpecies = (drawing: string): PackageSpeciesId =>
  drawing === 'engelmannSpruce' ? 'spruce' : (drawing as PackageSpeciesId)

/**
 * The survey's record with what the page draws laid over it: the same species, simulated deaths and narrowed crowns as
 * the page's own stand (`crownStand`), tree for tree.
 */
export function surveySource(
  centre: Position,
  datum: number,
  scan: Survey,
  scenario?: ForestScenario,
  evidence?: SentinelPair,
): SurveySource {
  const stand = crownStand(centre, scan.trees, scenario, false, false, evidence)
  const trees = treesWith(crownTrees(centre, datum, scan), (tree, i) => {
    const { drawing, slenderness } = stand[i]
    const [, , , height, width] = scan.trees[i]
    if (drawing === 'snag') {
      tree.state = 'dead'
      tree.stateFrom = 'rule'
      tree.crownShape = null
    } else if (slenderness !== width / height) {
      tree.crownWidth = height * slenderness
      tree.crownFrom = 'rule'
    }
  })
  return {
    centre,
    datum,
    survey: { ...scan, id: [scan.project, ...scan.days, ...centre, datum].join('/') },
    trees,
    drawAs: (_, i) => ({ species: engineSpecies(stand[i].drawing === 'snag' ? 'pine' : stand[i].drawing!) }),
    measuredCrowns: stand.some((tree) => tree.profile),
  }
}

/** Metres from the survey's centre to its edge, and between its ground posts. */
const SURVEY_HALF = 100
const POST_SPACING = 1

/** What a survey's scene carries past a live scene's: whose survey it is, and whether an engine may grow ground cover. */
export type SurveyPackage = LiveScenePackage & {
  survey: { id: string; project: string; days: readonly string[] }
  generatedGroundCover: boolean
}

/** The survey as a scene for an engine: its trees and its own 1 m ground. Its returns travel separately. */
export function surveyPackage(source: SurveySource, camera: SceneCamera, generatedGroundCover: boolean): SurveyPackage {
  const { centre, datum, survey, trees, drawAs } = source
  const side = (2 * SURVEY_HALF) / POST_SPACING + 1
  if (survey.ground.length !== side * side) throw new Error('Expected a square terrain grid')
  const scene = buildLiveScene({
    origin: { lng: centre[0], lat: centre[1] },
    shape: { near: { spacing: POST_SPACING, half: SURVEY_HALF } },
    // South to north, in centimetres from the same height as the crowns' bases.
    groundAt: (east, north) => {
      const cm = survey.ground[Math.round(north + SURVEY_HALF) * side + Math.round(east + SURVEY_HALF)]
      return cm === -32768 ? NaN : datum + cm / 100
    },
    trees: drawnTrees(trees, drawAs),
    treeSource: 'measured',
    camera,
    notes: ['Trees measured in one LiDAR survey. Their species are illustrative.'],
  })
  return {
    ...scene,
    survey: { id: survey.id, project: survey.project, days: survey.days },
    generatedGroundCover,
  }
}
