import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { usePanelRead } from '@/lib/state/web/hooks'
import type { Block, Plan } from '../plan'
import { groundReadAtom, type GroundReadState } from '../state/ground'
import type { GroundStage } from './groundRead'
import { groundReadCurrent, groundReadDate, groundReadFor, groundReadOf, groundReadServes } from './record'

const IDLE: GroundReadState = { status: 'idle' }
const today = () => new Date().toISOString().slice(0, 10)

export const stageText = (stage: GroundStage | null) =>
  !stage
    ? 'Starting the read…'
    : stage.kind === 'layer'
      ? `Reading ${stage.layer.title.toLowerCase()}… (${stage.done} of ${stage.total} layers read)`
      : `Reading RESULTS precedent: ${stage.step}…`

/**
 * The block's ground read and its click, as the review's summary and *On this ground* both show
 * them: the read kept with the plan, why it does not hold for this review (if it does not), and the
 * one run they share. An earlier review date is read as the ground stood then.
 */
export function useGroundRead(plan: Plan, block: Block, schedule: string) {
  const { state, start, cancel } = usePanelRead(groundReadAtom, IDLE)
  const read = groundReadOf(plan, block.id, schedule)
  const reviewDate = plan.reviews[block.id]?.date ?? profile.assessmentDate
  const asOf = groundReadFor(reviewDate, today())
  const problem = !read
    ? ''
    : !groundReadCurrent(plan, read)
      ? `The block shape changed since this read (${read.readOn}). Read it again before relying on it.`
      : !groundReadServes(read, reviewDate)
        ? `This read shows the ground on ${groundReadDate(read)}; the review is dated ${reviewDate}. Read it again for the review’s date before relying on it.`
        : ''
  return { state, cancel, read, reviewDate, asOf, problem, start: () => start({ plan, block, schedule, asOf }) }
}
