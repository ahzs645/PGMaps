import type { Position } from '@/lib/geo/sceneCamera'
import { buildImpostorAtlas, type ImpostorAtlas } from '@/lib/trees/impostor'
import { createTreeLayer } from '@/lib/trees/treeLayer'
import { coniferMesh } from '@/lib/trees/treeModel'
import { crownStand, type Crown } from './forestScene'
import type { ForestScenario } from './forestSimulation'
import type { SentinelPair } from './sentinel'
export type { Crown } from './forestScene'

type Style = 'foliage' | 'bare'
/** A survey's cards: the silhouettes its illustrative models fall back to, and the bare snag. */
let cards: ImpostorAtlas | undefined
const surveyCards = () =>
  (cards ??= buildImpostorAtlas(384, 'branch', ['pine', 'spruce', 'fir', 'aspen', 'birch', 'snag']))

/**
 * The page's own picture of one survey's crowns, drawn by the road view's tree layer: TreeGen meshes bent to each
 * measured crown, or in the plan plain cones cut to it.
 */
export function sceneStand(
  id: string,
  centre: Position,
  crowns: Crown[],
  plan: boolean,
  style: Style = 'foliage',
  generated = true,
  scenario?: ForestScenario,
  evidence?: SentinelPair,
) {
  const profiles = style !== 'bare' && crowns.some((c) => !!c[5])
  const layer = createTreeLayer(
    id,
    plan
      ? { profiles, style: 'solid', mesh: coniferMesh(profiles ? { radialSegments: 32 } : {}) }
      : { profiles, style: 'billboard', nearMeshes: generated, atlas: surveyCards(), crossedCards: 3 },
  )
  layer.setTrees(crownStand(centre, crowns, scenario, style === 'bare', plan, evidence))
  return layer
}

/** Small irregular six-sided mounds. Locations and heights are supplied by the study. */
export function shrubGeometry(crowns: Crown[], unit: number) {
  const vertices = new Float32Array(crowns.length * 6 * 3 * 6)
  let p = 0
  for (const [x, y, z, h, w] of crowns) {
    const seed = Math.abs(Math.sin(x * 77.1 + y * 30.4))
    const add = (angle: number, top: boolean, factor: number) => {
      const radius = top ? 0 : w * (0.5 + 0.09 * Math.sin(angle * 3 + seed))
      vertices[p++] = (x + Math.cos(angle) * radius) * unit
      vertices[p++] = -(y + Math.sin(angle) * radius) * unit
      vertices[p++] = (z + (top ? h : -0.25)) * unit
      vertices[p++] = (0.21 + seed * 0.2) * factor
      vertices[p++] = (0.38 + seed * 0.18) * factor
      vertices[p++] = 0.13 * factor
    }
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3 + seed,
        shade = 0.74 + 0.2 * Math.sin(a)
      add(a, false, shade)
      add(a + Math.PI / 3, false, shade)
      add(a, true, 1.14)
    }
  }
  return vertices
}
