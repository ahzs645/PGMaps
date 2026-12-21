import hart from '@/pages/dev-ski-hills/data/hart.json?raw'
import revelstoke from '@/pages/dev-ski-hills/data/revelstoke.json?raw'
import { hillItems, type SkiHill } from '@/pages/dev-ski-hills/skiHill'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'

const maps = { hart, revelstoke }
export function trails(id: SkiId) {
  const data = JSON.parse(maps[id]) as SkiHill
  const destination = skiDestinations[id]
  return { data, destination, items: hillItems(data, destination.name) }
}
