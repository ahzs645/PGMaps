import { Images } from '@maplibre/maplibre-react-native'
import { useEffect, type Dispatch, type SetStateAction } from 'react'
import { HAZARD_BAND_COLORS, VIOLATION_BAND_COLORS } from '@/lib/mapApps/foodBands'
import { CELL_SITE_BAND_COLORS } from '@/maps/networks/cellSites'
import { ringShapes } from './clusterRing'

const foodPalettes = { violations: VIOLATION_BAND_COLORS, hazard: HAZARD_BAND_COLORS }
/** The rings whose colours do not depend on what the map shows. */
export const ringPalettes = { ...foodPalettes, carrier: CELL_SITE_BAND_COLORS }
// One site adds one to each operator present, while point_count counts the site only once.
export const carrierBands = Object.fromEntries(
  CELL_SITE_BAND_COLORS.map((_, i) => {
    const key = 'carrier' + i
    return [
      key,
      [
        ['+', ['accumulated'], ['get', key]],
        ['get', 'site' + i],
      ],
    ]
  }),
)
export const clusterBands = Object.fromEntries(
  (Object.keys(foodPalettes) as (keyof typeof foodPalettes)[]).flatMap((mode) =>
    foodPalettes[mode].map((_, i) => {
      const key = mode + i
      return [
        key,
        [
          ['+', ['accumulated'], ['get', key]],
          ['case', ['==', ['get', mode === 'hazard' ? 'hazardIndex' : 'bandIndex'], i], 1, 0],
        ],
      ]
    }),
  ),
)
/** A cluster's points of each colour, by the number `categoryRings` gave them. */
export function categoryBands(palette: readonly string[]) {
  return Object.fromEntries(
    palette.map((_, i) => {
      const key = 'category' + i
      return [
        key,
        [
          ['+', ['accumulated'], ['get', key]],
          ['case', ['==', ['get', 'category'], i], 1, 0],
        ],
      ]
    }),
  )
}

/** The shapes every ring is made of (`clusterRing.ts`), added once for each street style. */
export function ClusterImages({ revision, refresh }: { revision: number; refresh: Dispatch<SetStateAction<number>> }) {
  // MapLibre Native puts an empty stand-in behind each picture while it decodes, without saying when they are
  // ready, and lays the icons out at its size. Lay them out again once the shapes are in.
  useEffect(() => {
    const timers = [180, 900, 2500].map((ms) => setTimeout(() => refresh((i) => i + 1), ms))
    return () => timers.forEach(clearTimeout)
  }, [refresh, revision])
  return <Images key={revision} images={ringShapes()} />
}
