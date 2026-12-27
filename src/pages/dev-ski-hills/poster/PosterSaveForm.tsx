import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CopyImageButton } from '@/components/ui/copy-image-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapSheetOutput } from '@/components/ui/map-sheet-output'
import { downloadBlob } from '@/lib/download'
import { DEFAULT_SHEET_OUTPUT } from '@/lib/forestry/blockSheet/sheetSeries'
import { browserSheetFileDeps } from '@/lib/mapSheet/sheetFileDeps'
import { sheetFile, withSheetExtension, type SheetFormat } from '@/lib/mapSheet/sheetFormats'
import type { Poster } from './usePoster'

/** The poster as it is painted, dot for dot. */
async function paintedPng({ images: [image] }: Poster): Promise<Blob> {
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d')?.drawImage(image, 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}

/** PDF and SVG are the sheet's own lines and text; PNG is the painting itself, in its own lettering. */
async function posterFile(poster: Poster, format: SheetFormat, title: string) {
  const deps = format === 'png' ? { rasterise: () => paintedPng(poster) } : await browserSheetFileDeps(format)
  return sheetFile(poster.sheet, format, deps, { title })
}

export default function PosterSaveForm({ poster, hillId, title }: { poster: Poster; hillId: string; title: string }) {
  const [output, setOutput] = useState(DEFAULT_SHEET_OUTPUT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inches = (points: number) => Math.round(points / 72)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const file = await posterFile(poster, output.format, `${title} trail map`)
      downloadBlob(file, withSheetExtension(`${hillId}-trail-map`, output.format))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The file could not be made.')
    }
    setBusy(false)
  }
  return (
    <div className="grid gap-3">
      <MapSheetOutput value={output} onChange={setOutput} mask={false} disabled={busy} />
      <p className="text-xs text-muted-foreground">
        Prints at {inches(poster.sheet.width)} by {inches(poster.sheet.height)} inches.
      </p>
      <div className="flex gap-2">
        <Button size="xs" onClick={save} disabled={busy}>
          {busy ? 'Making the file…' : 'Download'}
        </Button>
        <CopyImageButton png={() => paintedPng(poster)} />
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </div>
  )
}
