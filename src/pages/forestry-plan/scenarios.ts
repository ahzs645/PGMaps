import { addBlock, addSchedule, addShape, setArea, setEntry } from '../block-planning/edits'
import { emptyPlan, samplePlan, type Shape } from '../block-planning/plan'

export const scenarios = {
  princeGeorge: 'Prince George · Patch size',
  quesnel: 'Quesnel · Bouchie Creek',
  seebach: 'Prince George · Seebach Creek',
}
export type Scenario = keyof typeof scenarios

/** Practice cuts only. Use the original Prince George patch example for the landscape
 * comparison. Never assign a Prince George reporting unit to a watershed example. */
export function practicePlan(example: Scenario) {
  if (example === 'princeGeorge') return samplePlan()
  const [x, y] = example === 'quesnel' ? [-122.641, 53.006] : [-122.03, 54.395]
  const rectangle = (width: number): Shape => ({
    type: 'Polygon',
    coordinates: [
      [
        [x, y],
        [x + width, y],
        [x + width, y + 0.004],
        [x, y + 0.004],
        [x, y],
      ],
    ],
  })
  const plan = setArea(emptyPlan(2026), {
    source: 'Synthetic watershed exercise. Initially supplied without disturbance history.',
  })
  const proposed = addBlock(plan, scenarios[example], rectangle(0.008))
  const smaller = addShape(proposed.plan, proposed.id, 'Reduced footprint', rectangle(0.005))
  const alternative = addSchedule(smaller.plan, { kind: 'copy', name: 'Smaller cut', from: plan.reviewSchedule })
  const resized = setEntry(alternative.plan, alternative.id, proposed.id, { year: 2026, shape: smaller.id })
  return addSchedule(resized, { kind: 'follow', name: 'Deferred 10 years', from: plan.reviewSchedule, years: 10 }).plan
}
