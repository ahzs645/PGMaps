import { blockMeasures } from '@/lib/areaMeasures/areaMeasures'
import { nearHome, type HomePoint } from '@/lib/areaMeasures/nearHome'
import type { CityAccess } from '@/lib/cityAccess/types'
import { TREE_MEASURES } from './areaMeasureSet'
import { squareMiddles } from './squares'
import type { TreeCity } from './types'

/** Canopy near home by block and dissemination area, for the labs. */
export function treeMeasures(city: TreeCity, homes: HomePoint[], blocks: CityAccess['blocks']) {
  const { was, is, lost, gained } = city.squares
  // Every hectare counts the same: the part of one looked at is not published, and is nearly always all of it.
  const mean = (percents: number[], near: number[]) =>
    near.length ? near.reduce((sum, i) => sum + percents[i], 0) / near.length / 100 : null
  const values = nearHome(homes, blocks.id.length, squareMiddles(city), (near) => ({
    canopy: mean(is, near),
    canopy2019: mean(was, near),
    lost: mean(lost, near),
    gained: mean(gained, near),
  }))
  const change = values.canopy.map((now, i) => (now === null ? null : now - values.canopy2019[i]!))
  return blockMeasures(
    TREE_MEASURES,
    { place: city.name, release: city.release },
    blocks,
    Object.fromEntries(
      Object.entries({ ...values, change }).map(([key, column]) => [key, { values: column, digits: 4 }]),
    ),
  )
}
