import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { CaseReleases } from '../CaseReleases'
import type { LegalCase } from '../reviewFile'

/**
 * Step 3: the releases the selected case reads, each instrument's release in use along a time axis, whether it holds
 * the case's date and what to do when it does not (`CaseReleases`). The review's own *Releases in use* changes one
 * release in place; this step shows them all on their dates.
 */
export function ReleasesStep({
  legalCase,
  library,
  onChange,
}: {
  legalCase: LegalCase | undefined
  library: readonly Pack[]
  onChange: (id: string, review: ReviewCase) => void
}) {
  return <CaseReleases legalCase={legalCase} library={library} onChange={onChange} testId="legal-review-releases" />
}
