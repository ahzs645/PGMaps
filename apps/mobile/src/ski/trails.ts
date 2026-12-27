import troll from '@/pages/dev-ski-hills/data/troll.json?raw'
import hart from '@/pages/dev-ski-hills/data/hart.json?raw'
import revelstoke from '@/pages/dev-ski-hills/data/revelstoke.json?raw'
import revelstokeReport from '@/pages/dev-ski-hills/data/revelstoke-report.json?raw'
import type { RunReport } from '@/pages/dev-ski-hills/runReport'
import { hillItems, type SkiHill } from '@/pages/dev-ski-hills/skiHill'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'

const maps = { hart, revelstoke, troll }
// The resort's own report, read by hand. Never shown without its date (`docs/ski-hills.md`, Closed runs).
const reports: Partial<Record<SkiId, string>> = { revelstoke: revelstokeReport }
export function trails(id: SkiId) {
  const data = JSON.parse(maps[id]) as SkiHill
  const destination = skiDestinations[id]
  const report = reports[id] ? (JSON.parse(reports[id]) as RunReport) : null
  return { data, report, destination, items: hillItems(data, destination.name) }
}
