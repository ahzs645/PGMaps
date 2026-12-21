import { useState } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { PicturePreview } from '@/components/ui/picture-preview'
import { figureArtwork, svgDataUrl, type PortableFigure, type FigureFormat } from '@/lib/reportFigure'
import { ReportFigureFiles } from './ReportFigureFiles'

export interface FigureAction {
  label?: string
  build: () => PortableFigure
  fileName?: (format: FigureFormat) => string
}

/** Build only after a request. A change in selection reaches both the preview and download together. */
export function AnalysisFigureButton({ label = 'Report figure', build, fileName }: FigureAction) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ChartNoAxesCombined />
        {label}
      </Button>
      {open && (
        <PanelDialog open onOpenChange={setOpen} title={label} size="lg">
          <Content build={build} fileName={fileName} />
        </PanelDialog>
      )}
    </>
  )
}
function Content({ build, fileName }: FigureAction) {
  let figure, artwork
  try {
    figure = build()
    artwork = figureArtwork(figure)
  } catch (error) {
    return (
      <InlineAlert tone="error">{error instanceof Error ? error.message : 'Could not create this figure.'}</InlineAlert>
    )
  }
  return (
    <div className="space-y-3">
      <ReportFigureFiles chart={figure} fileName={fileName} />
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
    </div>
  )
}
