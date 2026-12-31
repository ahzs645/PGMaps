/** The answer on the fire hazard a cut leaves, in words. DOM- and network-free. */
import { ABATE_MONTHS, abateText, hazardForm } from '@/lib/forestry/fireHazard/form'
import type { Answer } from './answers'
import type { BlockFacts } from './auto/facts'
import { ha, joined } from './wording'

const LAW = 'Wildfire Regulation, s. 12.1, and BC Timber Sales’ Fire Hazard Assessment Guide (2024)'

export function hazardAnswer(
  { hazard, place }: Pick<BlockFacts, 'hazard' | 'place'>,
  hectares: number,
): Omit<Answer, 'topic' | 'from'> {
  const form = hazardForm(hazard ?? {}, hectares, place)
  const risk = hazard?.risk ?? []
  const rated =
    risk.length === 1
      ? `The province’s map rates the block ${risk[0].rating.toLowerCase()} for fire hazard after logging. `
      : risk.length
        ? `The province’s map rates ${joined(risk.map((r) => `${ha(r.ha)} ${r.rating.toLowerCase()}`))} for fire hazard after logging. `
        : ''
  return {
    verdict: 'later',
    words: rated + abateText(form),
    next: 'After logging, score the slash and the edges on site to finish the form.',
    assumes: `Distances and slope come from maps. The holder has ${ABATE_MONTHS.near} months from the start of logging to deal with slash within 2 km of a fire protection district or similar area, and ${ABATE_MONTHS.far} months elsewhere, unless a professional sets another time.`,
    law: LAW,
    hazard: form,
  }
}
