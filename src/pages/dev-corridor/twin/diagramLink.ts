import { stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { diagramForPoint } from '../shell/handoff'
import { corridorLink } from '../shell/views'
import { drawnRoute } from './exposure'
import type { Stretch } from './lines'
import type { TwinAsset, TwinCondition, TwinLine, TwinSupports } from './model'

interface Selection {
  tower: { supports: TwinSupports; index: number } | null
  pipe: { line: TwinLine; along: number } | null
  stretch: Stretch | null
  condition: TwinCondition | null
  asset: TwinAsset | null
}

/** Follow the same pin or line chainage as the replay. Leave the scenario, readings and clock behind. */
export function diagramForReplay({ tower, pipe, stretch, condition, asset }: Selection) {
  if (tower) {
    const { supports, index } = tower
    return diagramForPoint(supports.route[index].point, supports.name(index), 150, true)
  }
  if (pipe) {
    const point = stationAlong(pipe.line.path, pipe.along).point
    return diagramForPoint(point, pipe.line.name + ' · km ' + (pipe.along / 1000).toFixed(1), 250, true)
  }
  if (stretch) {
    const mid = (stretch.from + stretch.to) / 2
    const point = stationAlong(drawnRoute(stretch.line), mid).point
    return diagramForPoint(
      point,
      stretch.line.name + ' · km ' + (mid / 1000).toFixed(1),
      (stretch.to - stretch.from) * 0.6,
      true,
    )
  }
  if (condition) return diagramForPoint(condition.point, condition.place, 500, true)
  if (asset) return diagramForPoint(asset.point, asset.name, asset.ring, true)
  return corridorLink('diagram')
}
