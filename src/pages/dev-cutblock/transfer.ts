import type { NavigateFunction } from 'react-router-dom'
import type { PlanRoad } from '@/components/forestry/PlanBlockOffer'
import type { Surface } from '@pgmaps/geo-toolkit/editing'
import type { Block } from './model'
import { onMap } from './projection'

/** A plan's blocks and roads opened in the editor. Each block remembers the plan block it revises. */
export interface PlanBlocksForEditor {
  project: string
  active: string
  blocks: { id: string; name: string; source: string; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon }[]
  roads: PlanRoad[]
}

export const targets = [
  { path: '/dev/forestry/avast-volume', title: 'AVAST volume' },
  { path: '/dev/forestry/visual-quality', title: 'Visual quality' },
  { path: '/dev/forestry/thlb-impact', title: 'THLB impact' },
  { path: '/dev/forestry/road-design', title: 'Road design' },
]
/** Use the same File interface as each tool's local picker. Keep geometry out of URLs. */
export function sendBlocks(path: string, content: string, navigate: NavigateFunction) {
  const file = new File([content], 'cutblocks.geojson', { type: 'application/geo+json' })
  navigate(path, { state: { cutblockFile: file } })
}

const tooLarge = 'Boundary too large to transfer. Import the full polygon as GeoJSON in Block planning.'
/** Only the saved gross boundary goes to the harvest plan. */
export function planCandidate(b: Block, geometry: Surface, most = 300_000) {
  const candidate = {
    name: b.id,
    geometry: onMap(geometry),
    source: `Cutblock editor · ${b.id} · ${b.source}`,
    editor: true,
    ...(b.plan ? { plan: b.plan } : {}),
  }
  if (JSON.stringify(candidate).length > most) throw Error(tooLarge)
  return candidate
}
export function planCandidates(blocks: Block[]) {
  const all = blocks.flatMap((b) => (b.geometry ? [planCandidate(b, b.geometry, 2_000_000)] : []))
  if (JSON.stringify(all).length > 2_000_000)
    throw Error('Too many boundaries to send at once. Export the blocks as GeoJSON and import them in Block planning.')
  return all
}
