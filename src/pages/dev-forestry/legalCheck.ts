/**
 * The legal check of a visual quality objective on this page: the shared legal review
 * (`@/components/legal/CaseReview`, rules in `@/lib/legal/review/`) over the `view` scope's
 * releases (`bc.omineca.visual-quality`), fed what this page measures.
 *
 * - **The perspective figure** is the run's, at its assessment station, read only through
 *   `runFigures`: handed over as `via-perspective-v1`'s `cumulative-percent` when the run is
 *   ready, withheld with the run's first gap otherwise, so the fact stays unknown and every rule
 *   waiting on it stays open. A release that does not bind it (an earlier one) asks it instead.
 * - **The objective** the landform is assessed against is offered for the `vqo` question with its
 *   source, never set: the landform's objective may be a planning default, and which order
 *   established it is the reviewer's to say.
 *
 * The case is `ViaReview.legal`, a review record: out of `sceneFingerprint` and `AnalysisInput`,
 * so answering never stales the run. DOM- and network-free.
 */
import { measured, withheld, type Measurement } from '@/lib/legal/review/measurements'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { newReviewCase, scopeInstruments } from '@/lib/legal/review/scopes'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { withheldText, type RunFigures } from './runFigures'
import type { VisualQualityClassId } from './vqo'

/** The calculation this page runs for the rules (`packages/legal-rules/spatial/via-perspective.json`). */
export const VIA_PERSPECTIVE_OPERATION = 'via-perspective-v1'
export const VIA_PERSPECTIVE_OUTPUT = 'cumulative-percent'
/** What this page measures, for `CaseReview`'s `measures`. */
export const VIA_MEASURES: readonly string[] = [VIA_PERSPECTIVE_OPERATION]
/** The instruments the page's legal check reviews. */
export const VIEW_INSTRUMENTS: readonly string[] = scopeInstruments('view')
/** How an answer entered here names its place in its evidence. */
export const ENTERED_IN = 'the visual quality page'

/** The run's perspective figure for the rules, or why it is withheld. */
export function viaMeasurements(figures: RunFigures, where: string | null): Measurement[] {
  const figure = figures.state === 'ready' ? figures.perspective : null
  if (!figure)
    return [
      withheld(
        VIA_PERSPECTIVE_OPERATION,
        VIA_PERSPECTIVE_OUTPUT,
        `${withheldText(figures)} (visual quality page, ${VIA_PERSPECTIVE_OPERATION}).`,
      ),
    ]
  const value = Math.round(Math.min(100, Math.max(0, figure.cumulativePercent)) * 100) / 100
  return [
    measured(
      VIA_PERSPECTIVE_OPERATION,
      VIA_PERSPECTIVE_OUTPUT,
      value,
      `Perspective-view alteration from the assessment station${where ? ` (${where})` : ''}: existing ${round(figure.existingPercent)}%, other disturbance ${round(figure.disturbancePercent)}%, proposed ${round(figure.proposedPercent)}%, by terrain sightlines (${VIA_PERSPECTIVE_OPERATION}).`,
    ),
  ]
}

const round = (n: number) => (Math.round(n * 100) / 100).toString()

/** The pack's wording of each objective class, as the `vqo` question's choices name them. */
export const VQO_CHOICE: Record<VisualQualityClassId, string> = {
  preservation: 'Preservation',
  retention: 'Retention',
  'partial-retention': 'Partial retention',
  modification: 'Modification',
  'maximum-modification': 'Maximum modification',
}

/** An answer offered beside a question, used only on the reviewer's click. */
export interface FactOffer {
  fact: string
  value: string
  basis: string
}

/** The landform's objective, offered for `vqo` with where it came from. Nothing without a landform. */
export function objectiveOffer(
  landform: { name: string; objectiveId: VisualQualityClassId } | null,
  pack: Pick<Pack, 'facts'> | undefined,
): FactOffer | null {
  if (!landform) return null
  const value = VQO_CHOICE[landform.objectiveId]
  const choices = pack?.facts.find((f) => f.id === 'vqo')?.choices ?? []
  if (!choices.includes(value)) return null
  return {
    fact: 'vqo',
    value,
    basis: `The objective set for the landform "${landform.name}" in step 1 (check it against the order's map; it may be a planning default).`,
  }
}

/** The page's case: the one recorded, else a new `view` case on `date` with each instrument's release for it. */
export function viewCase(recorded: ReviewCase | undefined, date: string, library?: readonly Pack[]): ReviewCase {
  return recorded ?? newReviewCase('view', date, library)
}
