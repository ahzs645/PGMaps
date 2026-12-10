import { useMemo, useState } from 'react'
import { encodeFindingsReport, FINDINGS_REPORT_FORMAT, type FindingsReportEntry } from '@ahzs645/legalkit/rules'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { FramePages } from '@/components/ui/frame-pages'
import { InfoTip } from '@/components/ui/info-tip'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadBrandedHtml } from '@/branding/presentation'
import { downloadText } from '@/lib/download'
import { assessmentFindingEntries } from '@/lib/legal/review/legalKitFinding'
import { releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import { assessCase, reviewRecord, type LegalCase, type ReviewFile } from './reviewFile'
import { pitFindingEntries } from './pit/findings'
import { reviewSummaryHtml } from './summaryReport'

const fileName = (title: string | undefined) =>
  (title?.trim() || 'legal-review')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'legal-review'

type SummaryOf = 'case' | 'all'

/**
 * Save & export: the review summary to hand on (every case, or the case open), the review file, the reproducible
 * record of every case, and one case for the rules workbench. The summary's preview is the file that downloads.
 */
export function ExportDialog({
  open,
  onOpenChange,
  file,
  selected,
  library,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  file: ReviewFile
  selected: LegalCase | undefined
  library: readonly Pack[]
}) {
  const base = fileName(file.title)
  const json = (data: unknown, name: string) => downloadText(JSON.stringify(data, null, 2), name, 'application/json')
  const one = selected && !selected.pitPart ? assessCase(selected, library) : null
  const [summaryOf, setSummaryOf] = useState<SummaryOf>('case')
  const [findingsError, setFindingsError] = useState('')
  const of: SummaryOf = selected ? summaryOf : 'all'
  // The day goes in the document's properties, not on its pages; a preview is built only while the dialog is open.
  const day = new Date().toISOString().slice(0, 10)
  const summary = useMemo(
    () =>
      open && file.cases.length
        ? reviewSummaryHtml(file, library, { made: day, cases: of === 'case' && selected ? [selected] : file.cases })
        : '',
    [open, file, library, day, of, selected],
  )

  function exportFindings() {
    const entries: FindingsReportEntry[] = []
    const issues: { subject: string; message: string }[] = []
    for (const c of file.cases) {
      if (c.pitPart) {
        entries.push(...pitFindingEntries(c))
        continue
      }
      const result = assessCase(c, library)
      if ('error' in result) {
        issues.push({ subject: c.name, message: result.error })
        continue
      }
      const { releases } = result.assessment
      const assessed = new Set(releases.map(({ pack }) => releaseKey(pack)))
      const missing = c.review.selected.filter((id) => !assessed.has(id))
      if (missing.length)
        issues.push({ subject: c.name, message: `Selected releases outside this assessment: ${missing.join(', ')}` })
      if (!releases.length && !missing.length) issues.push({ subject: c.name, message: 'No releases were selected.' })
      for (const entry of assessmentFindingEntries(result.assessment, c)) entries.push(entry)
    }
    try {
      const text = encodeFindingsReport({
        format: FINDINGS_REPORT_FORMAT,
        producer: 'pgmaps',
        title: file.title?.trim() || (file.cases.some((c) => c.pitPart) ? 'Legal review' : 'Forestry legal review'),
        entries,
        issues,
      })
      downloadText(text, `${base}.findings.json`, 'application/json')
      setFindingsError('')
    } catch (error) {
      setFindingsError(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title="Save & export" size="lg">
      <div className="space-y-4 text-sm" data-testid="legal-review-export">
        <section className="space-y-2" data-testid="legal-review-summary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-medium">
              Review summary
              <InfoTip label="About the review summary">
                Each case’s findings, questions, evidence and follow-up records. Use the browser’s print dialog to save
                a PDF.
              </InfoTip>
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {selected && (
                <SegmentedControl<SummaryOf>
                  label="Cases in the summary"
                  size="sm"
                  value={of}
                  onChange={setSummaryOf}
                  options={[
                    { value: 'case', label: 'This case' },
                    { value: 'all', label: `Every case (${file.cases.length})` },
                  ]}
                />
              )}
              <Button
                type="button"
                size="sm"
                disabled={!summary}
                onClick={() =>
                  void downloadBrandedHtml(
                    summary,
                    `${base}${of === 'case' && selected ? `.${selected.id}` : ''}.summary.html`,
                  )
                }
              >
                Download summary
              </Button>
            </div>
          </div>
          {summary ? (
            <FramePages
              html={summary}
              title="Review summary"
              resetKey={of}
              className="h-[26rem] rounded-md border border-border"
            />
          ) : (
            <p className="text-xs text-muted-foreground">Add a case to write a summary.</p>
          )}
        </section>
        <section className="space-y-1">
          <h3 className="font-medium">Review file</h3>
          <p className="text-xs text-muted-foreground">
            Every case, its shape and its answers, to open here again (
            <code className="break-all text-2xs text-foreground">pgmaps-legal-review/v1</code>).
          </p>
          <Button type="button" size="sm" onClick={() => json(file, `${base}.legal-review.json`)}>
            Download review file
          </Button>
        </section>
        <section className="space-y-1">
          <h3 className="font-medium">Reproducible record</h3>
          <p className="text-xs text-muted-foreground">
            Each case with its dated assessment or footprint evidence review, including the sources and findings used.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!file.cases.length}
            onClick={() => json(reviewRecord(file, library, new Date().toISOString()), `${base}.record.json`)}
          >
            Download record
          </Button>
        </section>
        <section className="space-y-1">
          <h3 className="font-medium">LegalKit findings</h3>
          <p className="text-xs text-muted-foreground">
            A read-only report of the findings, citations, and evidence for all cases.
          </p>
          <Button type="button" size="sm" variant="outline" disabled={!file.cases.length} onClick={exportFindings}>
            Download case findings
          </Button>
          {findingsError && (
            <p className="text-xs text-danger" role="alert">
              {findingsError}
            </p>
          )}
        </section>
        {!selected?.pitPart && (
          <section className="space-y-1">
            <h3 className="font-medium">Selected case for the rules workbench</h3>
            <p className="text-xs text-muted-foreground">
              The case as a <code className="break-all text-2xs text-foreground">pgmaps-legal-assessment/v1</code> file,
              which the legal rules workbench reopens and recalculates.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!one || 'error' in one}
              onClick={() =>
                one && 'assessment' in one && json(one.assessment, `${base}.${selected!.id}.assessment.json`)
              }
            >
              Download case
            </Button>
            {one && 'error' in one && <p className="text-xs text-danger">{one.error}</p>}
          </section>
        )}
      </div>
    </DialogShell>
  )
}
