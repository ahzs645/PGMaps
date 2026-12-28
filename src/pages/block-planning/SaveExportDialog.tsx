import { lazy, Suspense, useState } from 'react'
import { Download } from 'lucide-react'
import { BrandRow } from '@/branding/BrandRow'
import { brandedHtml } from '@/branding/presentation'
import { exportBrand } from '@/branding/store'
import { useBranding } from '@/branding/useBranding'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { DocumentTitleField } from '@/components/ui/document-title-field'
import { FramePages } from '@/components/ui/frame-pages'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { downloadText } from '@/lib/download'
import { escapeHtml } from '@/lib/escapeHtml'
import { screenColour } from '@/lib/screenPage'
import { cn } from '@/lib/utils'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import {
  BLOCK_PLANNING_EXPORTS,
  buildExport,
  exportFileName,
  SUMMARY_HEADING,
  type BlockPlanningExport,
} from './exports'
import type { Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'

import type { PatchMethods } from './patchMethods/usePatchMethods'
import { localDayOf } from '@/lib/localDay'

const BlockReportDesigner = lazy(() => import('./BlockReportDesigner'))

const PREVIEW_CHARS = 30_000

/** A JSON file shown in the shared page viewer, so every preview has the same bar and gestures. */
const textPage = (text: string) =>
  `<!doctype html><meta charset="utf-8"><style>body{margin:0;color:${screenColour('fg')};background:${screenColour('bg')}}</style><pre style="font:12px/1.45 ui-monospace,monospace;white-space:pre-wrap;margin:12px">${escapeHtml(
    text.length > PREVIEW_CHARS ? text.slice(0, PREVIEW_CHARS) + '\n…' : text,
  )}</pre>`

/**
 * Save & export: every file the block planner writes, in one place. The preview is the file that
 * downloads, built from the same state; outputs that read the patch run wait for it.
 */
export function SaveExportDialog({
  open,
  onOpenChange,
  plan,
  result,
  running,
  library,
  onTitle,
  startAt,
  methods,
  onShow,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  plan: Plan
  result: PlanAnalysis | undefined
  running: boolean
  library: Pack[]
  /** Sets the summary's title (`setTitle`); `undefined` follows its default heading again. */
  onTitle: (title: string | undefined) => void
  /** The output to show when the dialog opens, when it was opened for one. */
  startAt?: BlockPlanningExport
  methods?: PatchMethods
  onShow?: (schedule: string, year: number) => void
}) {
  const [designer, setDesigner] = useState(false)
  const [chosen, setChosen] = useState<BlockPlanningExport>(startAt ?? 'plan')
  // Opened for an output: show it, once per opening.
  const [openedAt, setOpenedAt] = useState<BlockPlanningExport | undefined>()
  if (open && startAt && openedAt !== startAt) {
    setOpenedAt(startAt)
    setDesigner(false)
    setChosen(startAt)
  } else if (!open && openedAt) setOpenedAt(undefined)
  const output = BLOCK_PLANNING_EXPORTS.find((o) => o.id === chosen)!
  const today = localDayOf()
  const waiting = output.needsResult && !result
  let file: string | null = null
  let problem = ''
  // The printed summary in the brand chosen for exports (its tables, headings and logo), as it previews and saves.
  const branding = useBranding()
  const branded = (text: string) =>
    chosen === 'summary' ? brandedHtml(text, exportBrand(branding), branding.logo) : text
  if (open && !waiting && !designer) {
    try {
      file = branded(buildExport(chosen, plan, result, library, today))
    } catch (e) {
      problem = e instanceof Error ? e.message : 'The file could not be built.'
    }
  }
  const build = () => branded(buildExport(chosen, plan, result, library, today))
  const fileName = exportFileName(chosen, plan)
  return (
    <PanelDialog open={open} onOpenChange={onOpenChange} title="Save & export" size="xl" bodyClassName="p-0">
      <div
        className="grid min-h-[60vh] gap-3 p-3 md:grid-cols-[13rem_minmax(0,1fr)]"
        data-testid="block-planning-export"
      >
        <div className="space-y-2">
          <BrandRow />
          <ul className="space-y-1" aria-label="Outputs">
            {BLOCK_PLANNING_EXPORTS.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  aria-pressed={!designer && o.id === chosen}
                  onClick={() => {
                    setDesigner(false)
                    setChosen(o.id)
                  }}
                  className={cn(
                    'w-full rounded-md border px-2 py-1.5 text-left text-sm hover:bg-accent',
                    !designer && o.id === chosen && 'border-primary bg-accent font-medium',
                  )}
                >
                  {o.label}
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                aria-pressed={designer}
                className={cn(
                  'w-full rounded-md border px-2 py-1.5 text-left text-sm hover:bg-accent',
                  designer && 'border-primary bg-accent font-medium',
                )}
                onClick={() => setDesigner(true)}
              >
                Report designer
              </button>
            </li>
          </ul>
        </div>
        <section
          className="flex min-h-0 min-w-0 flex-col gap-2"
          aria-label={designer ? 'Report designer' : output.label}
        >
          {designer ? (
            <>
              <h3 className="text-sm font-semibold">Report designer</h3>
              <DocumentTitleField
                value={plan.title}
                follows={SUMMARY_HEADING}
                followsLabel="the assessment title"
                onChange={onTitle}
                printedOn="Shared with the assessment summary and saved with this plan."
              />
              {running && (
                <InlineAlert tone="info" loading>
                  Calculating schedule tables…
                </InlineAlert>
              )}
              <Suspense
                fallback={
                  <InlineAlert tone="info" loading>
                    Loading designer…
                  </InlineAlert>
                }
              >
                {open && <BlockReportDesigner plan={plan} result={result} methods={methods} onShow={onShow} />}
              </Suspense>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1">
                <h3 className="text-sm font-semibold">{output.label}</h3>
                <InfoTip label={`About ${output.label}`}>{output.description}</InfoTip>
              </div>
              {chosen === 'summary' && (
                <DocumentTitleField
                  value={plan.title}
                  follows={SUMMARY_HEADING}
                  followsLabel="the summary's own heading"
                  onChange={onTitle}
                  printedOn="It is the summary's heading and names its file. Saved with the plan."
                />
              )}
              {waiting ? (
                <InlineAlert tone="info" loading={running}>
                  {running
                    ? 'Waiting for the patch calculation to finish.'
                    : 'This file reads the patch calculation: set the reporting unit in step 1.'}
                </InlineAlert>
              ) : problem ? (
                <InlineAlert tone="error">{problem}</InlineAlert>
              ) : (
                file !== null && (
                  <FramePages
                    className="min-h-[50vh] flex-1 max-md:order-last"
                    title={output.label}
                    html={chosen === 'summary' ? file : textPage(file)}
                    page={chosen === 'summary' ? 'document' : 'screen'}
                    resetKey={chosen}
                  />
                )
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={file === null}
                  onClick={() => file !== null && downloadText(file, fileName, output.type.mime)}
                >
                  <Download className="size-4" />
                  Download
                </Button>
                <SaveAsButton
                  variant="outline"
                  disabled={file === null}
                  suggestedName={fileName}
                  fileType={output.type}
                  content={build}
                  rememberFolderAs="block-planning"
                />
              </div>
            </>
          )}
        </section>
      </div>
    </PanelDialog>
  )
}
