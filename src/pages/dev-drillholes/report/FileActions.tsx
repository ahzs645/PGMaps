import { useState } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { SelectField } from '@/components/ui/form-field'
import { FramePages } from '@/components/ui/frame-pages'
import { InlineAlert } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { titleFileStem } from '@/lib/documentTitle'
import { downloadBlob } from '@/lib/download'
import { profileHoles } from '@/lib/drillholes/drawings'
import { linkedDrawing } from '@/lib/drillholes/sheetLinks'
import { rasterizeSvg, figureTypes } from '@/lib/reportFigure'
import type { SaveFileType } from '@/lib/saveFile'
import type { SheetArtwork } from '@/lib/drillholes/sheetArtwork'
import type { Sheet } from '@/lib/drillholes/sheets'
import type { ReportSelection } from './selection'
import { fileTypes, previewHtml, reportFile, type Format } from './files'

const failure = (e: unknown) => (e instanceof Error ? e.message : 'The file could not be prepared.')

function FileActions<T extends string>({
  types,
  label,
  stem,
  button,
  initial,
  build,
  preview,
  atlasCount = 0,
  seriesCount = 0,
  profileCount = 0,
  offsets = false,
  scopeCount = 0,
}: {
  types: Record<T, SaveFileType>
  label: string
  stem: string
  button: string
  initial: T
  build: (format: T) => Promise<{ file: Blob; notes?: string }>
  preview?: () => Promise<string>
  atlasCount?: number
  seriesCount?: number
  profileCount?: number
  offsets?: boolean
  scopeCount?: number
}) {
  const [option, setFormat] = useState<T>(initial)
  const available = (key: T) =>
    (key !== 'atlas' || atlasCount > 0) &&
    (key !== 'series' || seriesCount >= 2) &&
    (key !== 'offsets' || offsets) &&
    (key !== 'profiles' || profileCount > 0)
  const format = available(option) ? option : initial
  const [error, setError] = useState('')
  const [notes, setNotes] = useState('')
  const [pending, setPending] = useState(false)
  const [html, show] = useState<string>()
  const fileType = types[format]
  const name =
    stem +
    (format === 'offsets'
      ? ' - Section offsets'
      : format === 'profiles'
        ? ' - Angled logs'
        : format === 'atlas'
          ? ' - Atlas'
          : format === 'series'
            ? ' - Plan and sections'
            : '') +
    '.' +
    fileType.extension
  async function content() {
    setError('')
    setNotes('')
    setPending(true)
    try {
      const result = await build(format)
      setNotes(result.notes ?? '')
      return result.file
    } finally {
      setPending(false)
    }
  }
  async function download() {
    try {
      downloadBlob(await content(), name)
    } catch (e) {
      setError(failure(e))
    }
  }
  async function open() {
    if (!preview) return
    setError('')
    setPending(true)
    try {
      show(await preview())
    } catch (e) {
      setError(failure(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {preview && (format === 'pdf' || format === 'docx' || format === 'html') && (
          <Button type="button" size="field" variant="outline" disabled={pending} onClick={open}>
            <FileText />
            Preview report
          </Button>
        )}
        <SelectField
          label={label}
          hideLabel
          value={format}
          disabled={pending}
          onChange={(e) => {
            setFormat(e.target.value as T)
            setError('')
            setNotes('')
          }}
          fieldClassName="min-w-0 flex-1 basis-40 sm:max-w-60"
        >
          {(Object.keys(types) as T[]).filter(available).map((k) => (
            <option value={k} key={k}>
              {types[k].description}
            </option>
          ))}
        </SelectField>
        <SaveAsButton
          size="field"
          variant="outline"
          suggestedName={name}
          fileType={fileType}
          rememberFolderAs="drillhole-reports"
          disabled={pending}
          content={content}
        />
        <Button size="field" type="button" onClick={download} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Download />}
          {format === 'offsets'
            ? 'Download offsets'
            : format === 'csv'
              ? 'Download evidence'
              : format === 'atlas'
                ? 'Download atlas'
                : format === 'series' || format === 'profiles'
                  ? 'Download set'
                  : button}
        </Button>
      </div>
      {format === 'offsets' && (
        <p className="text-xs text-muted-foreground">
          All selected collars and their inclusion decisions. Along is measured from the chosen collar. Positive offsets
          lie to the right looking along X–X′.
        </p>
      )}
      {format === 'profiles' && (
        <p className="text-xs text-muted-foreground">
          Includes {profileCount} of {scopeCount} holes with a usable dip and length. Each log starts at its own collar.
          A plan comes first when any of these collars can be mapped. Disputed positions stay off the plan.
        </p>
      )}
      {format === 'series' && (
        <p className="text-xs text-muted-foreground">
          Includes the plan and {seriesCount - 1} {seriesCount === 2 ? 'linked section' : 'linked sections'}. The
          selected drawing keeps its current style. The other sheets use their default styles.
        </p>
      )}
      {format === 'atlas' && (
        <p className="text-xs text-muted-foreground">
          Includes all {atlasCount} source sheets with the current label and grid settings. Select the source line on
          each drawing to open the archive. Contents switches apply to the report.
        </p>
      )}
      {format === 'csv' && (
        <p className="text-xs text-muted-foreground">
          Includes all usable log and assay rows for these holes, across all six metals. The contents switches apply to
          the printed report.
        </p>
      )}
      {notes && (
        <p role="status" className="text-xs text-muted-foreground">
          {notes}
        </p>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {html !== undefined && (
        <PanelDialog title="Report preview" eyebrow="HTML" size="xl" expandable onClose={() => show(undefined)}>
          <div className="h-[68dvh]">
            <FramePages html={html} page="document" title="Drillhole report" open={html} />
          </div>
        </PanelDialog>
      )}
    </div>
  )
}

export function ReportFiles({ selection }: { selection: ReportSelection }) {
  return (
    <FileActions<Format>
      label="Report format"
      types={fileTypes}
      atlasCount={selection.atlas?.length}
      seriesCount={selection.series?.length}
      offsets={Boolean(selection.projection)}
      profileCount={profileHoles(selection.data.holes).length}
      scopeCount={selection.data.holes.length}
      initial="pdf"
      stem={titleFileStem(selection.title, 'Drillholes')}
      button="Download report"
      build={(format) => reportFile(selection, format)}
      preview={() => previewHtml(selection)}
    />
  )
}

const drawings = {
  svg: figureTypes.svg,
  pdf: figureTypes.pdf,
  png: figureTypes.png,
  json: { ...figureTypes.json, description: 'Sheet data · JSON' },
}
export async function drawingFile(art: SheetArtwork, sheet: Sheet, format: keyof typeof drawings): Promise<Blob> {
  if (format === 'pdf') {
    const { atlasPdf } = await import('./atlas')
    return atlasPdf(1, () => art)
  }
  const payload =
    format === 'svg'
      ? linkedDrawing(art)
      : format === 'png'
        ? new Uint8Array(await rasterizeSvg(art.svg, 3200))
        : JSON.stringify([sheet], null, 2)
  return new Blob([payload], { type: drawings[format].mime })
}

export function DrawingFiles({ sheet, art }: { sheet: Sheet; art: SheetArtwork }) {
  return (
    <FileActions
      label="Drawing format"
      types={drawings}
      initial="svg"
      button="Download drawing"
      stem={titleFileStem(sheet.title, 'Drawing')}
      build={async (format) => ({ file: await drawingFile(art, sheet, format) })}
    />
  )
}
