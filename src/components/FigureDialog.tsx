import { useState } from 'react'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { PicturePreview } from '@/components/ui/picture-preview'
import { figureArtwork, svgDataUrl, type PortableFigure, type FigureFormat } from '@/lib/reportFigure'
import { EditCopy, ReportFigureFiles } from './ReportFigureFiles'

export interface FigureAction {
  label?: string
  build: () => PortableFigure
  fileName?: (format: FigureFormat) => string
  /** French controls, for the pages that have them. */
  fr?: boolean
}

/** Build only after a request. A change in selection reaches both the preview and download together. */
export function FigureDialog({ label, onClose, ...action }: FigureAction & { onClose: () => void }) {
  return (
    <PanelDialog open onOpenChange={onClose} title={label} size="lg">
      <Content {...action} />
    </PanelDialog>
  )
}
function Content({ build, fileName, fr }: FigureAction) {
  const [edit, setEdit] = useState(false)
  const [selection] = useState(() => {
    try {
      const figure = build()
      return { figure, artwork: figureArtwork(figure) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Could not create this figure.' }
    }
  })
  if (!selection.figure) return <InlineAlert tone="error">{selection.error}</InlineAlert>
  const { figure, artwork } = selection
  if (edit) return <EditCopy chart={figure} />
  return (
    <div className="space-y-3">
      <div className="h-[50dvh]">
        <PicturePreview
          title={figure.options.title ?? 'Report figure'}
          alt={figure.options.description ?? figure.options.title ?? 'Report figure'}
          src={svgDataUrl(artwork.svg)}
          width={artwork.width}
          height={artwork.height}
        />
      </div>
      {figure.options.description && <p className="text-xs text-muted-foreground">{figure.options.description}</p>}
      <ReportFigureFiles onEdit={() => setEdit(true)} chart={figure} fileName={fileName} fr={fr} />
    </div>
  )
}
