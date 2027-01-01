import { useEffect, useState } from 'react'
import type { Document } from 'document-kit'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FramePages } from '@/components/ui/frame-pages'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadBlob, downloadText } from '@/lib/download'
import { localDayOf } from '@/lib/localDay'
import { figureArtwork, rasterizeSvg, type PortableFigure } from '@/lib/reportFigure'
import { flowFigure, goldflowReport, storageFigure, type Drawn, type ReportInput } from './report'

/** The figure as vectors, with a picture for readers that take no SVG (Word before 2016). */
async function draw(figure: PortableFigure): Promise<Drawn> {
  const art = figureArtwork(figure)
  return { ...art, png: await rasterizeSvg(art.svg) }
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
type Written = { input: ReportInput; document: Document; html: string } | { input: ReportInput; error: string }

/** The runs on screen as a report to save. The kit that writes it loads with the first one. */
export function ReportDialog({ input, onClose }: { input: ReportInput; onClose: () => void }) {
  const day = localDayOf()
  const [written, setWritten] = useState<Written | null>(null)
  const [writing, setWriting] = useState<'docx' | 'pdf' | null>(null)
  const [note, setNote] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  useEffect(() => {
    let current = true
    void (async () => {
      const [flow, storage] = await Promise.all([
        draw(flowFigure(input)),
        input.storage && draw(storageFigure(input.study, input.storage.done, input.storage.zones)),
      ])
      const document = goldflowReport({ ...input, made: day }, { flow, storage })
      const { kitDocumentHtml } = await import('@/branding/kitDocumentFiles')
      const html = await kitDocumentHtml(document)
      if (current) setWritten({ input, document, html })
    })().catch((error: unknown) => {
      if (current) setWritten({ input, error: reasonOf(error) })
    })
    return () => {
      current = false
    }
  }, [input, day])
  const shown = written?.input === input ? written : null
  const ready = shown && 'document' in shown ? shown : null
  const name = `creek-report-${input.study.id}`

  async function download(format: 'docx' | 'pdf') {
    if (!ready || writing) return
    setWriting(format)
    setNote(null)
    try {
      const files = await import('@/branding/kitDocumentFiles')
      if (format === 'docx') {
        const bytes = await files.kitDocumentDocx(ready.document, day)
        downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: files.DOCX_TYPE }), `${name}.docx`)
      } else {
        const pdf = await files.kitDocumentPdf(ready.document, day)
        downloadBlob(new Blob([pdf.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), `${name}.pdf`)
        if (pdf.notes) setNote({ tone: 'info', text: pdf.notes })
      }
    } catch (error) {
      setNote({ tone: 'error', text: reasonOf(error) })
    } finally {
      setWriting(null)
    }
  }
  return (
    <DialogShell open onOpenChange={(open) => !open && onClose()} title="Report" size="lg">
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={!ready}
            onClick={() => ready && downloadText(ready.html, `${name}.html`, 'text/html')}
          >
            Web page
          </Button>
          <Button size="sm" variant="outline" disabled={!ready || !!writing} onClick={() => void download('docx')}>
            {writing === 'docx' ? 'Writing…' : 'Word'}
          </Button>
          <Button size="sm" variant="outline" disabled={!ready || !!writing} onClick={() => void download('pdf')}>
            {writing === 'pdf' ? 'Writing…' : 'PDF'}
          </Button>
        </div>
        {note && <InlineAlert tone={note.tone}>{note.text}</InlineAlert>}
        {shown && 'error' in shown ? (
          <InlineAlert tone="error">The report could not be written: {shown.error}</InlineAlert>
        ) : ready ? (
          <FramePages
            html={ready.html}
            title="Report"
            resetKey={name}
            className="h-[30rem] rounded-md border border-border"
          />
        ) : (
          <p className="text-xs text-muted-foreground">Writing the report…</p>
        )}
      </div>
    </DialogShell>
  )
}
