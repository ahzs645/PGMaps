import { spectralLoss, type SentinelPair } from './sentinel'
import catalog from './treegen.json'
import type { TreeSpeciesId, TreeStem } from '@/lib/trees/treeModel'

export { catalog }
export type ForestScenario = {
  /** Optional visual override. The inventory keeps its original species. */
  preset?: string
  sentinel?: boolean
  mortalityPercent: number
  years: number
}

export const baseline: ForestScenario = { mortalityPercent: 0, years: 10 }
const regional = new Map(catalog.entries.map((entry) => [entry.key, entry]))

// Preserve precise BC inventory codes that share a distant silhouette.
// Hybrids, genus-only records and unmatched taxa keep the stand's fallback.
const inventoryModels = new Map(
  Object.entries({
    PL: 'pine',
    PLI: 'pine',
    PLC: 'pine',
    PY: 'ponderosaPine',
    SE: 'engelmannSpruce',
    SW: 'spruce',
    SB: 'blackSpruce',
    SS: 'sitkaSpruce',
    BL: 'fir',
    FD: 'douglasFir',
    FDI: 'douglasFir',
    FDC: 'douglasFir',
    HW: 'hemlock',
    CW: 'westernRedcedar',
    YC: 'yellowCedar',
    LW: 'westernLarch',
    AT: 'aspen',
    EP: 'birch',
    MB: 'bigleafMaple',
    DR: 'redAlder',
    QG: 'garryOak',
  }),
)
export function inventoryDrawing(code?: string | null) {
  const key = inventoryModels.get(code?.trim().toUpperCase() ?? '')
  return key && regional.has(key) ? key : undefined
}

export function scenarioLabel(scenario?: ForestScenario) {
  if (!scenario) return ''
  const { preset, mortalityPercent, years } = scenario
  return [
    scenario.sentinel && 'Sentinel-2',
    preset && regional.get(preset)?.name,
    mortalityPercent > 0 && mortalityPercent + '%/yr · ' + years + ' yr',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function silhouetteFor(key: string): TreeSpeciesId {
  return (regional.get(key)?.silhouette as TreeSpeciesId | undefined) ?? 'pine'
}

/** Saved previews and shared URLs have the same units and bounds. */
export function readScenario(input?: Partial<ForestScenario>): ForestScenario {
  const { preset, mortalityPercent = 0, years = baseline.years } = input ?? {}
  return {
    ...(input?.sentinel === true ? { sentinel: true } : {}),
    ...(preset && regional.has(preset) ? { preset } : {}),
    mortalityPercent:
      Number.isFinite(mortalityPercent) && mortalityPercent >= 0 && mortalityPercent <= 100 ? mortalityPercent : 0,
    years: Number.isInteger(years) && years >= 0 && years <= 100 ? years : baseline.years,
  }
}

/** Constant independent annual risk, applied to stems present at the start of this scenario. */
export function mortalityFraction({ mortalityPercent, years }: ForestScenario, loss = 0) {
  return 1 - (1 - Math.min(1, (mortalityPercent * (1 + loss)) / 100)) ** years
}

// A stable uniform quantile at each stem, independent of draw order, camera and species.
// Reuse it across horizons so a longer run cannot bring a dead stem back to life.
function quantile(tree: TreeStem) {
  let h = Math.imul(Math.round(tree.lng * 1e7), 0x9e3779b1) ^ Math.round(tree.lat * 1e7)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

/** The same stem standing dead: a bare snag, no wider than its branches. */
export function deadStem<T extends TreeStem>(tree: T): T {
  return { ...tree, profile: undefined, drawing: 'snag', slenderness: Math.min(0.088, tree.slenderness) }
}

/** Run on the original stand after harvest and regeneration, before choosing any renderer. */
export function simulateStand<T extends TreeStem>(trees: T[], scenario?: ForestScenario, evidence?: SentinelPair): T[] {
  if (!scenario) return trees
  const { preset, ...risk } = readScenario(scenario)
  const probability = mortalityFraction(risk)
  const pair = risk.sentinel && evidence
  if (!probability && !preset && !pair) return trees
  return trees.map((tree) => {
    if (tree.drawing === 'snag') return tree
    const values = pair && pair.at(tree.lng, tree.lat)
    const loss = values ? spectralLoss(values) : 0
    if (probability && quantile(tree) < (loss ? mortalityFraction(risk, loss) : probability)) return deadStem(tree)
    // Relative to each original crown, uniform across LODs. Never change position or height.
    if (loss) return { ...tree, drawing: preset ?? tree.drawing, slenderness: tree.slenderness * (1 - 0.2 * loss) }
    return preset ? { ...tree, drawing: preset } : tree
  })
}
