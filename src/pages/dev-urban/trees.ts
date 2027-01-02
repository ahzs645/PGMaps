/**
 * The City's tree inventory as stems for the shared tree layer (`src/lib/trees/treeLayer.ts`). The inventory has a name
 * for about three in four trees, a trunk diameter for two in three and almost no heights, so sizes are mostly a rule's
 * and the drawing is the nearest one the layer has. Display only: nothing here is measured from. No DOM or network.
 */
import { geometryBounds, pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import { isBroadleaf, type TreeSpeciesId, type TreeStem } from '@/lib/trees/treeModel'
import type { SiteBuilding } from './types'

/** How a kind of street tree grows: its height when old, the trunk (cm) by which most of that is reached, and its crown
 * across over its height. */
type Growth = { tall: number; trunkCm: number; spread: number; typical: number }
const SHADE: Growth = { tall: 18, trunkCm: 30, spread: 0.55, typical: 7 }
const SMALL: Growth = { tall: 8, trunkCm: 15, spread: 0.65, typical: 4 }
const COLUMN: Growth = { tall: 20, trunkCm: 30, spread: 0.2, typical: 7 }
const CONIFER: Growth = { tall: 24, trunkCm: 35, spread: 0.34, typical: 8 }

/** The first match wins, so narrow names come before the genus. */
const KINDS: [name: RegExp, species: TreeSpeciesId, growth: Growth][] = [
  [/columnar|lombardy/i, 'aspen', COLUMN],
  [/crabapple|cherry|lilac|hawthorn|mtn ash|mountain ash|amur|may tree/i, 'redAlder', SMALL],
  [/spruce/i, 'spruce', CONIFER],
  [/mugo/i, 'pine', SMALL],
  [/\bpine/i, 'pine', CONIFER],
  [/douglas/i, 'douglasFir', CONIFER],
  [/hemlock/i, 'hemlock', CONIFER],
  [/larch|tamarack/i, 'westernLarch', CONIFER],
  [/\bfir\b/i, 'fir', CONIFER],
  [/birch/i, 'birch', SHADE],
  [/cottonwood|balsam poplar|hybrid poplar/i, 'cottonwood', SHADE],
  [/aspen|poplar/i, 'aspen', SHADE],
  [/oak/i, 'garryOak', SHADE],
]
/** Ash, elm, maple, linden and the rest, and any tree without a name. */
const OTHER = ['bigleafMaple', SHADE] as const

export const CITY_TREE_DRAWINGS: TreeSpeciesId[] = [...new Set([...KINDS.map(([, species]) => species), OTHER[0]])]

const positive = (value: unknown) => (typeof value === 'number' && value > 0 && Number.isFinite(value) ? value : null)

/** Trunk diameter in centimetres. Newly planted trees are entered in metres (0.035), and 0 means not measured. */
export function trunkCm(value: unknown) {
  const size = positive(value)
  return size === null ? null : size < 0.5 ? size * 100 : size
}

/** How a City tree is drawn. `estimated` is false only where the City recorded its height. */
export function cityTreeSize(properties: GeoJSON.GeoJsonProperties) {
  const name = typeof properties?.CommonName === 'string' ? properties.CommonName : ''
  const [, species, growth] = KINDS.find(([pattern]) => pattern.test(name)) ?? [null, ...OTHER]
  const recorded = positive(properties?.TreeHeight_m)
  const trunk = trunkCm(properties?.DBH)
  const heightM =
    recorded ?? (trunk === null ? growth.typical : 1.3 + (growth.tall - 1.3) * (1 - Math.exp(-trunk / growth.trunkCm)))
  return { species, heightM, crownM: heightM * growth.spread, estimated: recorded === null }
}

const fraction = (n: number) => n - Math.floor(n)

/**
 * The stems to draw, each the same on every visit. A tree inside a shown footprint is left out: a proposed building
 * takes its place, and beside an existing one the two sources only disagree about where the wall is.
 */
export function cityTreeStems(
  trees: GeoJSON.FeatureCollection<GeoJSON.Point>,
  buildings: readonly Pick<SiteBuilding, 'geometry'>[],
): TreeStem[] {
  const footprints = buildings.flatMap(({ geometry }) => {
    const box = geometryBounds(geometry)
    return box ? [{ geometry, box }] : []
  })
  return trees.features.flatMap(({ geometry, properties }): TreeStem[] => {
    const [lng, lat] = geometry.coordinates
    const built = footprints.some(
      ({ geometry: footprint, box: [w, s, e, n] }) =>
        lng >= w && lng <= e && lat >= s && lat <= n && pointInPolygon(footprint, lng, lat),
    )
    if (built) return []
    const { species, heightM, crownM } = cityTreeSize(properties)
    const seed = fraction(Math.sin(lng * 127_100 + lat * 311_700) * 43_758.5453)
    return [
      {
        lng,
        lat,
        // The studio's 3D map is flat, buildings included.
        elevationMeters: 0,
        heightMeters: heightM,
        slenderness: crownM / heightM,
        species,
        // Young conifers keep branches to the ground.
        ...(!isBroadleaf(species) && heightM < 10 ? { form: 'young' as const } : {}),
        variant: Math.floor(seed * 4),
        tone: fraction(seed * 97),
      },
    ]
  })
}
