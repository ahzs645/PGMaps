import { type SentinelPair } from './sentinel'
import type { ForestScenario } from './forestSimulation'
import { crownStand, type Crown } from './forestScene'
export type { Crown } from './forestScene'
import type { Position } from '@/lib/geo/sceneCamera'
import { coniferMesh } from './treeModel'
import { createTreeLayer } from './treeLayer'
import { buildImpostorAtlas } from './impostor'

type Style = 'foliage' | 'bare'
const atlases: Partial<Record<Style, ReturnType<typeof buildImpostorAtlas>>> = {}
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
      : {
          profiles,
          style: generated ? 'generated' : 'billboard',
          detailSource: style === 'bare' ? 'bare' : 'conifer',
          atlas: (atlases[style] ??= buildImpostorAtlas(384, style)),
          crossedCards: 3,
        },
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
