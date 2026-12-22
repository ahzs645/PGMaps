import { addBlock, addDisturbance, addSchedule, addShape, setArea, setEntry } from '../block-planning/edits'
import { emptyPlan, type Shape } from '../block-planning/plan'

/** The example plans, by their first name and what each one is for. */
export const scenarios = {
  princeGeorge: 'Prince George · Wansa',
  quesnel: 'Quesnel · Bouchie Creek',
  seebach: 'Prince George · Seebach Creek',
}
export type Scenario = keyof typeof scenarios
export const scenarioDetails: Record<Scenario, string> = {
  princeGeorge:
    'Four spruce blocks on BCTS ground. One sits beside a 2017 opening and one crosses into mule deer winter range.',
  quesnel: 'A Douglas-fir block and an aspen block in one watershed, with a smaller cut to compare.',
  seebach: 'Two subalpine fir and spruce blocks beside recent openings, with a smaller cut to compare.',
}

interface Example {
  blocks: {
    name: string
    year: number
    species: string
    stand: { age: number; curve: { age: number; volume: number }[] }
    geometry: Shape
    alternative?: { name: string; geometry: Shape }
  }[]
  openings: { sourceId: number; opening: number | null; year: number; geometry: Shape }[]
}

const START = 2026
/** The biodiversity order's reporting unit the blocks lie in. Quesnel is outside that order. */
const UNITS: Partial<Record<Scenario, { district: string; ndu: string }>> = {
  princeGeorge: { district: 'Prince George', ndu: 'McGregor Plateau' },
  seebach: { district: 'Prince George', ndu: 'Wet Mountain' },
}

/**
 * An example plan: made-up blocks on real ground (`examples.json`). Each boundary follows mature stands in
 * the provincial inventory, away from mapped cutblocks, streams, lakes, wetlands and private parcels, and
 * the openings beside them are the mapped ones. Nobody has proposed these blocks.
 */
export async function practicePlan(example: Scenario) {
  const { blocks, openings } = ((await import('./examples.json')).default as unknown as Record<Scenario, Example>)[
    example
  ]
  let plan = setArea(emptyPlan(START), {
    ...UNITS[example],
    source: 'Example blocks on real ground. Openings since 2006 near them are from DataBC, read December 2026.',
  })
  for (const o of openings)
    plan = addDisturbance(plan, {
      name: `Cutblock ${o.opening ? `opening ${o.opening}` : o.sourceId} · ${o.year}`,
      kind: 'harvest',
      year: o.year,
      yearBasis: 'source-attribute',
      dataBcId: `cut:${o.sourceId}`,
      source: `Consolidated cutblocks (DataBC), record ${o.sourceId}, outline simplified`,
      geometry: o.geometry,
    }).plan
  const others: { block: string; year: number; shape: string }[] = []
  for (const b of blocks) {
    const added = addBlock(plan, b.name, b.geometry)
    plan = setEntry(added.plan, plan.reviewSchedule, added.id, { year: b.year })
    plan = {
      ...plan,
      blocks: plan.blocks.map((block) =>
        block.id === added.id
          ? {
              ...block,
              source: `Example block, ${b.species}`,
              stand: {
                year: START,
                ...b.stand,
                source: 'Age and volume from the provincial inventory. The growth curve is illustrative.',
                history: [],
              },
            }
          : block,
      ),
    }
    if (!b.alternative) continue
    const shape = addShape(plan, added.id, b.alternative.name, b.alternative.geometry)
    plan = shape.plan
    others.push({ block: added.id, year: b.year, shape: shape.id })
  }
  const smaller = addSchedule(plan, {
    kind: 'copy',
    name: example === 'princeGeorge' ? 'Adjusted boundaries' : 'Smaller cut',
    from: plan.reviewSchedule,
  })
  plan = others.reduce((p, o) => setEntry(p, smaller.id, o.block, { year: o.year, shape: o.shape }), smaller.plan)
  return addSchedule(plan, { kind: 'follow', name: 'Deferred 10 years', from: plan.reviewSchedule, years: 10 }).plan
}
