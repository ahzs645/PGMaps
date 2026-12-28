/**
 * fireCastor's ignition-escape model: the probability that an ignition grows past 1 ha.
 *
 * Provenance: bcgov/fireCastor `fireCastor.R` (`calcProbEscapeSpread`) at
 * 010df7eebdfa612f1d9d5d51f4391d84257abbf1, Copyright 2023 Province of British Columbia (file header), Apache-2.0
 * (see NOTICE.md). The vegetation classes are its SQL CASE; the coefficients, training means and
 * standard deviations are copied from the R. The method summary is
 * `r_background_scripts/fireCastor_summary_methods.md` (Kleynhans et al., in prep.): a binomial
 * logistic regression fitted to BC Wildfire Service ignitions 2009–2022. The per-FRT spread models,
 * the lavaf3r occurrence and size models and the spread simulation are not ported.
 */

export const FIRE_REGIME_TYPES = [5, 7, 9, 10, 11, 12, 13, 14, 15] as const
export type FireRegimeType = (typeof FIRE_REGIME_TYPES)[number]

/** Training-data means and standard deviations the R standardises with. */
export const ESCAPE_SCALING = {
  logRoad: { mean: 5.097055, sd: 2.597461 },
  age: { mean: 120.166, sd: 85.30555 },
  cmiMin: { mean: -3.781409, sd: 2.057488 },
  cmi0405: { mean: -1.543075, sd: 4.799872 },
  ppt06: { mean: 3.266183, sd: 31.41604 },
} as const

const COEFFICIENTS = {
  intercept: -0.68527,
  logRoad: 0.53639,
  veg: { 2: -0.36274, 3: -0.03281, 4: 0.25007, 5: 0.43167 } as Record<number, number>,
  age: 0.03254,
  cmiMin: -0.04028,
  cmi0405: -0.04596,
  ppt06: -0.07107,
  frt: {
    7: -0.26646,
    9: 0.37979,
    10: -0.90951,
    11: -0.11104,
    12: -0.85132,
    13: -1.12419,
    14: -1.08702,
    15: -1.88731,
  } as Record<number, number>,
  vegByAge: { 2: 0.42769, 3: 0.05108, 4: -0.03732, 5: 0.03412 } as Record<number, number>,
  cmiMinBy0405: 0.06054,
} as const

/** Climate anomalies against the reference period (ClimateBC), as fireCastor's `climate_data`. */
export interface EscapeClimate {
  /** Lowest monthly CMI, May–August, minus the period's (cm). */
  cmiMin: number
  /** Mean April–May CMI minus the period's (cm). */
  cmi0405Diff: number
  /** June precipitation minus the period's (mm). */
  ppt06Diff: number
}

/** The training means: every climate term standardises to 0. */
export const TRAINING_MEAN_CLIMATE: EscapeClimate = {
  cmiMin: ESCAPE_SCALING.cmiMin.mean,
  cmi0405Diff: ESCAPE_SCALING.cmi0405.mean,
  ppt06Diff: ESCAPE_SCALING.ppt06.mean,
}

export interface VegetationInput {
  height: number | null
  basalArea: number | null
  /** Deciduous share 0–1 (castordb `dec_pcnt`). */
  deciduous: number | null
  /** BCLCS level 1 is 'V' (vegetated); null when unknown. */
  vegetated: boolean | null
}

/**
 * fireCastor's `veg_cat`: 1 conifer, 2 mixed, 3 deciduous (each ≥ 4 m tall and ≥ 8 m²/ha), 4 young or
 * open vegetated, 5 other vegetated, 6 not vegetated; null where the SQL CASE matches nothing
 * (unknown BCLCS), which the R then scores as class 1.
 */
export function vegetationCategory({ height, basalArea, deciduous, vegetated }: VegetationInput): number | null {
  const stocked = height !== null && basalArea !== null && height >= 4 && basalArea >= 8
  if (stocked && deciduous !== null) {
    if (1 - deciduous >= 0.75) return 1
    if (1 - deciduous >= 0.25) return 2
    if (deciduous >= 0.75) return 3
  }
  if (!stocked && deciduous !== null && 1 - deciduous >= 0 && vegetated === true) return 4
  if (vegetated === true) return 5
  if (vegetated === false) return 6
  return null
}

export interface EscapeInput {
  /** Metres to the nearest unrecovered road (disturbanceCastor's `road_distance`). */
  roadDistance: number
  age: number
  vegCategory: number | null
  frt: FireRegimeType
  climate: EscapeClimate
}

/** Linear predictor of the escape model, as written in the R. */
export function escapeLogit({ roadDistance, age, vegCategory, frt, climate }: EscapeInput): number {
  const s = ESCAPE_SCALING
  const logRoad = (Math.log(roadDistance + 1) - s.logRoad.mean) / s.logRoad.sd
  const ageScale = (age - s.age.mean) / s.age.sd
  const cmiMin = (climate.cmiMin - s.cmiMin.mean) / s.cmiMin.sd
  const cmi0405 = (climate.cmi0405Diff - s.cmi0405.mean) / s.cmi0405.sd
  const ppt06 = (climate.ppt06Diff - s.ppt06.mean) / s.ppt06.sd
  const veg = vegCategory ?? 1
  const c = COEFFICIENTS
  return (
    c.intercept +
    c.logRoad * logRoad +
    (c.veg[veg] ?? 0) +
    c.age * ageScale +
    c.cmiMin * cmiMin +
    c.cmi0405 * cmi0405 +
    c.ppt06 * ppt06 +
    (c.frt[frt] ?? 0) +
    (c.vegByAge[veg] ?? 0) * ageScale +
    c.cmiMinBy0405 * cmiMin * cmi0405
  )
}

/** Probability an ignition escapes past 1 ha; 0 on non-vegetated land (class 6). */
export function escapeProbability(input: EscapeInput): number {
  if (input.vegCategory === 6) return 0
  return 1 / (1 + Math.exp(-escapeLogit(input)))
}
