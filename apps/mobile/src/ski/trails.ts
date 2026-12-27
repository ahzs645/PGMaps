import { trailAssets } from './trailAssets'
import type { RunReport } from '@/pages/dev-ski-hills/runReport'
import { hillItems, type SkiHill } from '@/pages/dev-ski-hills/skiHill'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'

export function trails(id: SkiId) {
  const { map, report: snapshot } = trailAssets[id]
  const data = JSON.parse(map) as SkiHill
  const destination = skiDestinations[id]
  const report = snapshot ? (JSON.parse(snapshot) as RunReport) : null
  return { data, report, destination, items: hillItems(data, destination.name) }
}
