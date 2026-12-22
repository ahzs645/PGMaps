import { useMemo, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { ReportFigureFiles } from '@/components/ReportFigureFiles'
import { BrandRow } from '@/branding/BrandRow'
import { useBranding } from '@/branding/useBranding'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { DocumentContents } from '@/components/ui/document-contents'
import { DocumentTitleField } from '@/components/ui/document-title-field'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { PdfPages } from '@/components/ui/pdf-pages'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { withDocumentTitle } from '@/lib/documentTitle'
import { downloadBlob } from '@/lib/download'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { BlockFacts } from '../auto/facts'
import { withAutomatic } from '../auto/notes'
import type { Ruling } from '../rulings'
import { useAnswers } from '../useAnswers'
import type { ReportInput } from './report'
import { planningReportAtom } from './state/web'

function FileActions({ file, stem, extension }: { file: Blob; stem: string; extension: 'docx' | 'pdf' }) {
  const name = stem + '.' + extension
  const format = extension === 'docx' ? 'Word' : 'PDF'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant={extension === 'pdf' ? 'default' : 'outline'} onClick={() => downloadBlob(file, name)}>
        <Download className="size-4" aria-hidden />
        Download {format}
      </Button>
      <SaveAsButton
        size="sm"
        variant="outline"
        content={() => file}
        suggestedName={name}
        fileType={{ extension, mime: file.type, description: format + ' document' }}
        rememberFolderAs="forestry-report"
        aria-label={'Save ' + format + ' as'}
      />
    </div>
  )
}

/** The dialog owns one build and releases both files on close. A change to the input,
 * report options or export brand withholds the old preview and both downloads together. */
export default function PlanningReport({
  plan,
  rows: saved,
  facts,
  rulings,
  projectName,
  onClose,
}: Omit<ReportInput, 'answers' | 'facts'> & { facts: BlockFacts[]; rulings: Ruling[]; onClose: () => void }) {
  const { assume, offerTarget } = useMyDefaults()
  const rows = useMemo(() => withAutomatic(plan, saved, facts, assume), [plan, saved, facts, assume])
  const answers = useAnswers(plan, rows, facts, rulings, plan.reviewSchedule)
  const [title, setTitle] = useState<string>()
  const [schedule, setSchedule] = useState(plan.reviewSchedule)
  const [contents, setContents] = useState<Record<string, string>>({
    sales: 'on',
    roads: 'on',
    diagram: 'on',
    answers: 'on',
    details: 'on',
    comparison: 'off',
  })
  const branding = useBranding()
  const request = useMemo(
    () => ({
      plan,
      rows,
      answers,
      offerTarget,
      facts,
      projectName,
      brand: branding,
      options: {
        ...withDocumentTitle('title', title),
        comparison: contents.comparison === 'on',
        mapSchedule: contents.diagram === 'on' ? schedule : undefined,
        sales: contents.sales === 'on',
        roads: contents.roads === 'on',
        answers: contents.answers === 'on',
        details: contents.details === 'on',
      },
    }),
    [plan, rows, answers, offerTarget, facts, projectName, branding, title, schedule, contents],
  )
  const [result, build] = useOwnedRun(planningReportAtom)
  const finished = settledSuccess(result)
  const files = finished?.input === request ? finished : undefined
  const error = failureText(result, 'Could not build the report. Try again without the diagram.')
  return (
    <PanelDialog
      title="Planning report"
      eyebrow="Save & export"
      size="xl"
      expandable
      onClose={onClose}
      contentProps={{ 'data-testid': 'forestry-report' }}
    >
      <div className="grid min-w-0 gap-4 md:grid-cols-[19rem_minmax(0,1fr)]">
        <section aria-label="Report options" className="min-w-0 space-y-3">
          <BrandRow accent="theme" />
          <DocumentTitleField
            value={title}
            follows={projectName}
            onChange={setTitle}
            printedOn="This title applies to the current export."
          />
          <DocumentContents
            subject="the planning report"
            parts={[
              { key: 'summary', label: 'Harvest alternatives', state: 'on', locked: 'All schedules' },
              ...(plan.sales ? [{ key: 'sales', label: 'Timber sales', state: contents.sales }] : []),
              ...(facts.some((f) => f.access)
                ? [{ key: 'roads', label: 'Roads and haul', state: contents.roads }]
                : []),
              { key: 'comparison', label: 'Gross hectares by schedule', state: contents.comparison },
              { key: 'diagram', label: 'Footprint diagram', state: contents.diagram },
              { key: 'history', label: 'Disturbance history', state: 'on', locked: 'Sources and coverage' },
              { key: 'blocks', label: 'Block comparisons', state: 'on', locked: 'All blocks' },
              { key: 'answers', label: 'Does it meet the rules', state: contents.answers },
              { key: 'details', label: 'Check details', state: contents.details },
            ]}
            onState={(key, state) => setContents((values) => ({ ...values, [key]: state }))}
            onStates={(changes) => setContents((values) => ({ ...values, ...changes }))}
          />
          {contents.diagram === 'on' && (
            <SelectField
              label="Diagram schedule"
              value={schedule}
              onValueChange={setSchedule}
              description="Includes roads saved with those cuts. This does not change the schedule under review."
            >
              {plan.schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>
          )}
          <p className="text-xs text-muted-foreground">
            The report uses results that still match the project. It looks nothing new up.
          </p>
          <Button
            onClick={() => build(request)}
            disabled={result.waiting || !branding.ready}
            variant={files ? 'outline' : 'default'}
          >
            <FileText className="size-4" aria-hidden />
            {result.waiting ? 'Building report…' : files ? 'Rebuild preview' : 'Build preview'}
          </Button>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          {files?.notes && <InlineAlert tone="warning">{files.notes}</InlineAlert>}
          {files?.comparison && <ReportFigureFiles chart={files.comparison} />}
          {files?.pdf && <FileActions file={files.pdf} stem={files.stem} extension="pdf" />}
          {files && <FileActions file={files.word} stem={files.stem} extension="docx" />}
        </section>
        {files?.pdf ? (
          <PdfPages className="h-[65vh] min-w-0" title="Planning report" source={files.pdf} />
        ) : (
          <div
            className="flex min-h-28 items-center justify-center rounded-lg border bg-muted/30 p-4 text-center text-sm text-muted-foreground"
            role="status"
          >
            {result.waiting
              ? 'Preparing the printable pages…'
              : files
                ? 'Word file ready.'
                : 'Build a preview to check the pages and download the report.'}
          </div>
        )}
      </div>
    </PanelDialog>
  )
}
