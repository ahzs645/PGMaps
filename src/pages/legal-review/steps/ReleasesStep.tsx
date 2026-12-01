import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { CaseReleases } from '../CaseReleases'
import type { LegalCase } from '../reviewFile'

/**
 * Step 3: the releases the selected case reads, each instrument's release in use along a time axis, whether it holds
 * the case's date and what to do when it does not. The same list as the Releases pane beside the map
 * (`CaseReleases`), here for a layout that hides that pane and for the phone.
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
