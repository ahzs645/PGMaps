/**
 * How a harvest schedule moves fireCastor's ignition-escape probability: for each period of a Castor
 * run, the escape model (fireEscape.ts) on every cell's age, height and yield-curve basal area and
 * deciduous share at that age, and its distance to the nearest unrecovered road (disturbance.ts).
 * PGMaps' summary, not an upstream report: fireCastor feeds these probabilities to its ignition
 * sampling and spread simulation, which are not ported.
 */
import { interpolateYield } from './growth'
import {
  escapeProbability,
  TRAINING_MEAN_CLIMATE,
  vegetationCategory,
  type EscapeClimate,
  type FireRegimeType,
} from './fireEscape'
import type { CastorPixel, CastorYieldCurve } from './types'

export interface FireExposureOptions {
  /** Fire regime type for cells without an `frt` attribute (Erni et al. 2020). */
  frt: FireRegimeType
  climate: EscapeClimate
}

export const DEFAULT_FIRE_EXPOSURE_OPTIONS: FireExposureOptions = { frt: 12, climate: TRAINING_MEAN_CLIMATE }

/** What exposure needs beyond the disturbance landscape: curves and each cell's curve before harvest. */
export interface FireExposureInputs {
  curves: readonly CastorYieldCurve[]
  initialCurveIds: ReadonlyArray<string | undefined>
}

const fraction = (value: number | undefined) => (value === undefined ? null : value > 1 ? value / 100 : value)

/** Escape probability per cell at one report time; null where the cell has no stand age. */
export function escapeByCell(
  pixels: readonly CastorPixel[],
  inputs: FireExposureInputs,
  state: {
    age: ReadonlyArray<number | null>
    height: ReadonlyArray<number | null>
    harvested: ReadonlyArray<boolean>
    roadDistance: Float64Array
  },
  options: FireExposureOptions,
): Array<number | null> {
  const curves = new Map(inputs.curves.map((curve) => [curve.id, curve]))
  return pixels.map((pixel, i) => {
    const age = state.age[i]
    if (age === null || !Number.isFinite(state.roadDistance[i])) return null
    const curveId = state.harvested[i] ? pixel.curveId : (inputs.initialCurveIds[i] ?? pixel.curveId)
    const curve = curveId === undefined ? undefined : curves.get(curveId)
    const point = curve?.points.length ? interpolateYield(curve, age) : undefined
    const bclcs = pixel.attributes?.bclcs_level_1
    const treed = pixel.attributes?.treed
    const vegetated =
      typeof bclcs === 'string' ? bclcs === 'V' : treed === undefined || treed === null ? true : Number(treed) === 1
    const vegCategory = vegetationCategory({
      height: state.height[i],
      basalArea: point?.basalArea ?? pixel.basalArea ?? null,
      deciduous: fraction(point?.deciduousPercent ?? pixel.deciduousPercent),
      vegetated,
    })
    const frt = Number(pixel.attributes?.frt)
    return escapeProbability({
      roadDistance: state.roadDistance[i],
      age,
      vegCategory,
      frt: (Number.isFinite(frt) ? frt : options.frt) as FireRegimeType,
      climate: options.climate,
    })
  })
}
