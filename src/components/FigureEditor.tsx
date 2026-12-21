import { ChartEditor } from '../../vendor/graph-kit/src/react/ChartEditor'
import { readFigure } from '../../vendor/graph-kit/src/report'
import { titleFileStem } from '@/lib/documentTitle'
import { InlineAlert } from '@/components/ui/map-panels'
import type { PortableFigure } from '@/lib/reportFigure'
import { useState } from 'react'

/** A selection is captured exactly once, even when a live station refreshes.
 * Opening a new file or editing the series never writes into the host's data. */
export default function FigureEditor({ chart }: { chart: PortableFigure }) {
  const [snapshot] = useState(() => {
    try {
      return { initial: readFigure(chart) }
    } catch (error) {
      return { error: String(error) }
    }
  })
  if (!snapshot.initial) return <InlineAlert tone="error">{snapshot.error}</InlineAlert>
  return (
    <div className="min-w-0 space-y-3">
      <p className="text-sm text-muted-foreground">
        Editing a copy of the selected data. Save Chart JSON to reopen your changes. The original view stays linked to
        its filters.
      </p>
      <ChartEditor
        initial={snapshot.initial}
        fileName={titleFileStem(chart.options.title || chart.source || '', 'Figure')}
        writePdf={async (pages) => (await import('@/lib/figurePdf')).writeFigurePages(pages)}
      />
    </div>
  )
}
