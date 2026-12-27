import { diameter } from '../property/model'
import { estimatedDbh } from '../allometry'

// A small copy of the two vectors in property/inputs/forest.gz. The regression
// test verifies these and refits the height curves against all 7,745 donor stems.
export const crownFit = {
  diameter: [-0.20770399855567456, 0.9941740537431436, 0.20013280133706537, 1.0329311605869438],
  limits: [10.050048828125, 61.31999206542969, 1, 101],
}
type HeightFit = [factor: number, exponent: number, minHeight: number, maxHeight: number]
export const pooled: HeightFit = [0.6600658201890164, 1.1495481986236227, 10.1, 60.8]
// log(DBH) ~ log(H) with empirical smearing. Only groups with at least 30 stems.
// A polygon's leading species is never a species observation for an individual tree.
export const bySpecies: Record<string, HeightFit> = {
  PL: [0.45716459090233796, 1.2633628428671249, 10.1, 31.2],
  SW: [0.6372509998404647, 1.182049640134752, 10.1, 43.7],
  BL: [0.9652033651743045, 1.0743492644323547, 10.1, 33.5],
  AT: [0.5827874616745626, 1.1623013014903076, 10.3, 46.3],
  SB: [0.6041487089853456, 1.1828770798238866, 10.1, 24.5],
  SE: [0.5290195051348401, 1.3481168490314868, 10.1, 27],
  AC: [0.37924951576795085, 1.3317058378443756, 10.2, 42.6],
  EP: [0.13542597685809524, 1.6574869728942228, 10.2, 38],
  FD: [0.9618137343675056, 1.0720836021910256, 10.1, 60.8],
  PJ: [0.4350151311672855, 1.269187941777768, 10.6, 19.4],
  CW: [1.6175509320701527, 0.9309607650684936, 10.2, 51.1],
  HW: [0.7268254359541741, 1.0847957525975565, 10.1, 56.9],
  BA: [0.39410987852973045, 1.3760594314336443, 10.7, 21.8],
  LW: [0.2658812482443303, 1.3975385258158266, 10.4, 35],
}

function heightCurve(h: number, fit?: HeightFit) {
  if (!fit || h < fit[2] || h > fit[3]) return null
  return fit[0] * h ** fit[1]
}
export function diameters(
  h: number,
  area: number | null,
  width: number | null,
  factor: number,
  species: string,
  model = crownFit,
) {
  const fit = area !== null && Number.isFinite(area) && area > 0 ? diameter(model, { h, area }) : null
  const jucker = estimatedDbh(h, width, factor)
  const code = species === 'FDI' ? 'FD' : species === 'PLI' ? 'PL' : species
  return {
    global:
      jucker !== null &&
      width !== null &&
      h >= 1.3 &&
      h <= 72.5 &&
      width >= 0.1 &&
      width <= 41 &&
      jucker >= 1 &&
      jucker <= 293
        ? jucker
        : null,
    bc: fit && !fit.extrapolated && Number.isFinite(fit.dbh) && fit.dbh > 0 ? fit.dbh : null,
    heightOnly: heightCurve(h, pooled),
    reviewedSpecies: heightCurve(
      h,
      Object.prototype.hasOwnProperty.call(bySpecies, code) ? bySpecies[code] : undefined,
    ),
  }
}
