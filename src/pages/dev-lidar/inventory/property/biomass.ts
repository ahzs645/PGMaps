// PGMaps approximations fitted to synthetic Canadian NFI individual tree calculator
// outputs. Refit and validation cases in scripts/lidar/hybrid/tree_biomass.py.
import curves from './treeMass.json'
import type { Forest } from './model'
import type { Mix } from './grid'

export const calculator = 'https://nfi.nfis.org/en/biomass_calc'
export const massModel = 'PGMaps NFI approximation v1 · BC ecozone 14, PJ 9'
export function beyondMassFit(dbh: number, height: number) {
  return dbh < 5 || dbh > 115 || height < 10 || height > 50
}
export interface Mass {
  wood: number
  bark: number
  branches: number
  foliage: number
  biomass: number
  carbon: number
}
const zero = (): Mass => ({ wood: 0, bark: 0, branches: 0, foliage: 0, biomass: 0, carbon: 0 })
export function addMass(to: Mass, src: Mass, factor: number) {
  to.wood += src.wood * factor
  to.bark += src.bark * factor
  to.branches += src.branches * factor
  to.foliage += src.foliage * factor
  to.biomass += src.biomass * factor
  to.carbon += src.carbon * factor
}
export function sumMass(list: (Mass | null)[], factor = 1) {
  let total: Mass | null = null
  for (const mass of list) if (mass) addMass((total ??= zero()), mass, factor)
  return total
}
// Component values are oven-dry kg per tree. Carbon is elemental C.
export function treeMass(code: string, dbh: number, height: number, fraction: number): Mass | null {
  if (!Object.prototype.hasOwnProperty.call(curves, code) || !(dbh > 0 && height > 0 && Number.isFinite(dbh + height)))
    return null
  const [wood, bark, branches, foliage] = curves[code as keyof typeof curves].map(([a, b, c, k]) =>
    Math.max(0, k + Math.exp(a + b * Math.log(dbh) + c * Math.log(height))),
  )
  const biomass = wood + bark + branches + foliage
  return { wood, bark, branches, foliage, biomass, carbon: biomass * fraction }
}
// Apply the nonlinear function to each live donor stem, including nonmerchantable
// stems. Cache per-hectare totals within this run before weighting each cell.
export function donorStock(model: Forest, fraction: number) {
  return model.donors.map(({ stems, ha }) => {
    const mix: Mix = {}
    const tonnes = zero()
    let covered = 0,
      outside = 0
    for (const [h, d, code] of stems) {
      const mass = treeMass(code, d, h, fraction)
      if (!mass) continue
      addMass(tonnes, mass, 1 / (1000 * ha))
      covered += 1 / ha
      if (beyondMassFit(d, h)) outside += 1 / ha
      mix[code] = (mix[code] ?? 0) + 1 / ha
    }
    return { mix, tonnes, covered, outside }
  })
}
export function cellStock(donors: ReturnType<typeof donorStock>, weights: Float64Array, ha: number) {
  const mix: Mix = {}
  const total = zero()
  let covered = 0,
    outside = 0
  weights.forEach((w, i) => {
    if (!w) return
    const d = donors[i]
    addMass(total, d.tonnes, w * ha)
    covered += d.covered * w * ha
    outside += d.outside * w * ha
    for (const [code, n] of Object.entries(d.mix)) mix[code] = (mix[code] ?? 0) + n * w * ha
  })
  // The species of a peak is unknown. Average the mass predictions over
  // supported stem shares in its cell, without assigning a species label.
  for (const k of Object.keys(mix)) mix[k] = (100 * mix[k]) / covered
  return { mix, hybrid: covered > 0 ? total : null, covered, outside }
}
export function peakMass(mix: Mix, dbh: number, height: number, fraction: number) {
  let result: Mass | null = null
  for (const [sp, share] of Object.entries(mix)) {
    const mass = treeMass(sp, dbh, height, fraction)
    if (mass && share > 0) addMass((result ??= zero()), mass, share / 100)
  }
  return result
}
