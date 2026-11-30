import { Link } from 'react-router-dom'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToolSection } from '@/components/ui/tool-section'
import { releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../../packages/legal-rules/src/releaseWindow'
import { instrumentOf } from '@/lib/legal/review/caseEdits'
import { covers, releaseLines } from '@/lib/legal/review/releaseHistory'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import type { LegalCase } from '../reviewFile'

/**
 * Step 3: the releases the selected case reads, each instrument's profile releases with their windows, which one the
 * case's date selects, and whether that release covers the date. Changing the date or a release happens in Review.
 */
export function ReleasesStep({ legalCase, library }: { legalCase: LegalCase | undefined; library: readonly Pack[] }) {
  if (!legalCase)
    return (
      <div className="p-3">
        <InlineAlert tone="info">Choose a case in Cases first.</InlineAlert>
      </div>
    )
  const lines = releaseLines(REVIEW_SCOPES[legalCase.scope].releases)
  const date = legalCase.review.date
  return (
    <>
      <ToolSection
        title={`${legalCase.name} · ${date}`}
        defaultOpen
        help="Each instrument's current release is listed first, then its releases for earlier dates. A release covers the dates its stored texts were in force; a date it does not cover is not assessed, never read as not applying."
      >
        <div className="space-y-3 text-xs" data-testid="legal-review-releases">
          {lines.map((line) => {
            const chosen = legalCase.review.selected.find((k) => instrumentOf(k) === line.instrument)
            const title = library.find((p) => p.id === line.instrument)?.title ?? line.instrument
            return (
              <div key={line.instrument}>
                <p className="font-medium">{title}</p>
                <ul className="mt-0.5 space-y-0.5">
                  {line.keys.map((key, i) => {
                    const pack = library.find((p) => releaseKey(p) === key)
                    if (!pack) return <li key={key}>{key}: not in this browser&apos;s library</li>
                    const window = releaseWindow(pack)
                    const inUse = key === chosen
                    return (
                      <li key={key} className={inUse ? 'font-semibold' : 'text-muted-foreground'}>
                        {pack.version} · {window.from} to {window.through}
                        {i === 0 ? ' · current' : ' · earlier dates'}
                        {inUse
                          ? covers(pack, date)
                            ? ' · in use, covers the date'
                            : ' · in use, does not cover the date'
                          : ''}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
          {!lines.length && <p className="text-muted-foreground">The profile lists no releases for this scope yet.</p>}
        </div>
      </ToolSection>
      <ToolSection title="The law behind the rules">
        <p className="text-xs">
          Install other releases, read each section&apos;s coverage, or reopen a case record in the{' '}
          <Link className="underline" to="/dev/legal-rules">
            legal rules workbench
          </Link>
          . Every citation in Review opens its provision as BC Laws prints it.
        </p>
      </ToolSection>
    </>
  )
}
