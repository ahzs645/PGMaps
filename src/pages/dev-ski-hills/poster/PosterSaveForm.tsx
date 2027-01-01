import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CopyImageButton } from '@/components/ui/copy-image-button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapSheetOutput } from '@/components/ui/map-sheet-output'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { toBase64 } from '@/lib/bytes'
import { downloadBlob } from '@/lib/download'
import { DEFAULT_SHEET_OUTPUT } from '@/lib/forestry/blockSheet/sheetSeries'
import { withPngResolution } from '@/lib/mapSheet/png'
import { browserSheetFileDeps } from '@/lib/mapSheet/sheetFileDeps'
import {
  SHEET_FORMAT_INFO,
  SHEET_PNG_DPI,
  sheetFile,
  withSheetExtension,
  type SheetFileDeps,
  type SheetFormat,
} from '@/lib/mapSheet/sheetFormats'
import signTypeface from '../../../../vendor/brandkit/library/fonts/desktop/Inter-SemiBold.ttf?url'
import { SIGN_INCHES, SIGN_SIDE } from './messages'
import type { Poster } from './usePoster'

/** The poster as it is painted, dot for dot. */
async function paintedPng({ images: [image] }: Poster): Promise<Blob> {
  const canvas = new OffscreenCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  if (!context) throw Error('This browser cannot draw the PNG. Try PDF instead.')
  context.drawImage(image, 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}

/** Embed the print face so a printer need not substitute fonts. Keep the sheet's standard face as a fallback. */
async function signFont(): Promise<SheetFileDeps['configurePdf']> {
  try {
    const file = await fetch(signTypeface)
    if (!file.ok) return
    const face = toBase64(await file.arrayBuffer())
    return (pdf) => {
      const name = 'Inter-SemiBold'
      pdf.addFileToVFS(name + '.ttf', face)
      pdf.addFont(name + '.ttf', name, 'normal', 'Identity-H')
      return { body: name, heading: name, custom: true }
    }
  } catch {
    return undefined
  }
}

/** The larger PNG redraws the sheet's lines and letters at print resolution over the same terrain. */
async function posterFile(poster: Poster, format: SheetFormat, title: string, print: boolean) {
  const painted = format === 'png' && !print
  const deps: SheetFileDeps = painted ? { rasterise: () => paintedPng(poster) } : await browserSheetFileDeps(format)
  if (format === 'pdf' && poster.layout === 'sign') deps.configurePdf = await signFont()
  const file = await sheetFile(poster.sheet, format, deps, { title })
  if (format !== 'png') return file
  return withPngResolution(file, painted ? (poster.images[0].width * 72) / poster.sheet.width : SHEET_PNG_DPI)
}

export default function PosterSaveForm({ poster, hillId, title }: { poster: Poster; hillId: string; title: string }) {
  const [output, setOutput] = useState(DEFAULT_SHEET_OUTPUT)
  const [print, setPrint] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inches = (points: number) => Math.round(points / 72)
  const sign = poster.layout === 'sign'
  const png = sign && output.format === 'png'
  const description = {
    png: 'One image of the sign. The print version redraws text and lines at higher resolution.',
    pdf: 'Print at actual size. Lines, symbols and text stay sharp at any scale. The terrain and logo are images.',
    svg: 'Edit the named layers in Illustrator or Inkscape. The terrain and logo are embedded images.',
  }
  const name = withSheetExtension(`${hillId}-trail-${sign ? 'sign' : 'map'}`, output.format)
  const content = () => posterFile(poster, output.format, `${title} trail ${sign ? 'sign' : 'map'}`, png && print)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      downloadBlob(await content(), name)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The file could not be made.')
    }
    setBusy(false)
  }
  return (
    <div className="grid gap-3">
      <div>
        <p className="text-sm font-medium">{sign ? 'Square trail sign' : 'Trail map poster'}</p>
        <p className="text-xs text-muted-foreground">
          Prints at {inches(poster.sheet.width)} by {inches(poster.sheet.height)} inches{sign && ' (3 × 3 ft)'}.
        </p>
      </div>
      <MapSheetOutput
        value={output}
        onChange={setOutput}
        formatDescription={sign ? description[output.format] : undefined}
        mask={false}
        disabled={busy}
      />
      {png && (
        <SelectField
          label="PNG resolution"
          value={print ? 'print' : 'web'}
          onChange={(event) => setPrint(event.target.value === 'print')}
          disabled={busy}
        >
          <option value="web">
            Web · {SIGN_SIDE} × {SIGN_SIDE} px
          </option>
          <option value="print">
            Print · {SIGN_INCHES * SHEET_PNG_DPI} × {SIGN_INCHES * SHEET_PNG_DPI} px
          </option>
        </SelectField>
      )}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button size="xs" onClick={save} disabled={busy}>
          {busy ? 'Making the file…' : 'Download'}
        </Button>
        <SaveAsButton
          size="xs"
          icon={false}
          suggestedName={name}
          fileType={SHEET_FORMAT_INFO[output.format]}
          content={content}
          disabled={busy}
        />
        <CopyImageButton icon={false} png={png ? content : () => paintedPng(poster)} disabled={busy} />
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </div>
  )
}
