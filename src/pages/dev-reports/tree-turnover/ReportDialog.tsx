import { useEffect, useMemo, useState } from 'react'
import { BrandRow } from '@/branding/BrandRow'
import { useBranding } from '@/branding/useBranding'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { DocumentContents } from '@/components/ui/document-contents'
import { DocumentTitleField } from '@/components/ui/document-title-field'
import { FramePages } from '@/components/ui/frame-pages'
import { InlineAlert } from '@/components/ui/map-panels'
import { withDocumentTitle } from '@/lib/documentTitle'
import { downloadBlob, downloadText } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { treeTurnover } from '../catalogue'
import type { ReportInput } from './document'
import { reportAtom } from './state/web'

type Props = Pick<ReportInput, 'result' | 'selection' | 'axes'> & { onClose: () => void }

export default function ReportDialog({ result, selection, axes, onClose }: Props) {
  const [title, setTitle] = useState<string>()
  const [parts, setParts] = useState<Record<string, string>>({ figure: 'on', zones: 'on' })
  const brand = useBranding()
  const request = useMemo(
    () => ({
      result,
      selection,
      axes,
      brand,
      ...withDocumentTitle('title', title),
      figure: parts.figure === 'on',
      zones: parts.zones === 'on',
    }),
    [result, selection, axes, brand, title, parts],
  )
  const [output, build] = useOwnedRun(reportAtom)
  useEffect(() => {
    if (brand.ready) build(request)
  }, [brand.ready, request, build])
  const ready = settledSuccess(output)
  const files = ready?.input === request ? ready : undefined
  const error = failureText(output, 'Could not create the report.')
  return (
    <PanelDialog title="Tree turnover report" eyebrow="Save & export" onClose={onClose} size="xl" expandable>
      <div className="grid min-w-0 gap-4 md:grid-cols-[19rem_minmax(0,1fr)]">
        <section aria-label="Report options" className="min-w-0 space-y-4">
          <BrandRow accent="theme" />
          <DocumentTitleField
            value={title}
            follows={treeTurnover.title}
            followsLabel="the study title"
            onChange={setTitle}
            printedOn="This heading appears in the Word, PDF and web files."
          />
          <DocumentContents
            subject="the tree turnover report"
            parts={[
              { key: 'regional', label: 'Regional rates', state: 'on', locked: 'Selected sample' },
              { key: 'figure', label: 'Climate and time chart', state: parts.figure },
              { key: 'zones', label: 'Ecological zones', state: parts.zones },
              { key: 'methods', label: 'Methods and sources', state: 'on', locked: 'Study limits' },
            ]}
            onState={(key, state) => setParts((p) => ({ ...p, [key]: state }))}
            onStates={(changes) => setParts((p) => ({ ...p, ...changes }))}
          />
          <p className="text-xs leading-5 text-muted-foreground">
            This selection includes {result.intervals.length} intervals.{' '}
            {request.figure && 'The chart uses the selected axes and includes points outside the current zoom.'}
          </p>
          {error && (
            <InlineAlert tone="error">
              <p className="mb-2">{error}</p>
              <Button size="sm" variant="outline" onClick={() => build(request)}>
                Try again
              </Button>
            </InlineAlert>
          )}
          {files?.notes && <InlineAlert tone="warning">{files.notes}</InlineAlert>}
          {files && (
            <div className="flex flex-wrap gap-2">
              {files.pdf && (
                <Button size="sm" onClick={() => files.pdf && downloadBlob(files.pdf, files.stem + '.pdf')}>
                  PDF
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => downloadBlob(files.word, files.stem + '.docx')}>
                Word
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => downloadText(files.html, files.stem + '.html', 'text/html')}
              >
                Web page
              </Button>
            </div>
          )}
        </section>
        {files ? (
          <FramePages
            title="Tree turnover report"
            html={files.html}
            resetKey={files.stem}
            className="h-[63vh] min-w-0"
          />
        ) : !error ? (
          <InlineAlert loading>Preparing the report…</InlineAlert>
        ) : null}
      </div>
    </PanelDialog>
  )
}
