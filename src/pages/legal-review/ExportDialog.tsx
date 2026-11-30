import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { downloadText } from '@/lib/download'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { assessCase, reviewRecord, type LegalCase, type ReviewFile } from './reviewFile'

const fileName = (title: string | undefined) =>
  (title?.trim() || 'legal-review')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'legal-review'

/** Save & export: the review file, the reproducible record of every case, and one case for the rules workbench. */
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
  const one = selected ? assessCase(selected, library) : null
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title="Save & export" size="md">
      <div className="space-y-4 text-sm" data-testid="legal-review-export">
        <section className="space-y-1">
          <h3 className="font-medium">Review file</h3>
          <p className="text-xs text-muted-foreground">
            Every case, its shape and its answers, to open here again (`pgmaps-legal-review/v1`).
          </p>
          <Button type="button" size="sm" onClick={() => json(file, `${base}.legal-review.json`)}>
            Download review file
          </Button>
        </section>
        <section className="space-y-1">
          <h3 className="font-medium">Reproducible record</h3>
          <p className="text-xs text-muted-foreground">
            Every case with the shared evaluator&apos;s assessment: its date, the releases, the facts and every finding.
            Never a binding decision.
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
          <h3 className="font-medium">Selected case for the rules workbench</h3>
          <p className="text-xs text-muted-foreground">
            The case as a `pgmaps-legal-assessment/v1` file, which the legal rules workbench reopens and recalculates.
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
      </div>
    </DialogShell>
  )
}
