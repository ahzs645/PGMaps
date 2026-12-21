import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { ReportDesigner, rasterizeChart, type ReportPreset } from '@pgmaps/geo-toolkit/visualizations/react'
import type { ReportDataset, ReportRow, ReportResult } from '@pgmaps/geo-toolkit/visualizations'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { InfoTip } from '@/components/ui/info-tip'
import { titleFileStem } from '@/lib/documentTitle'
import { downloadBlob } from '@/lib/download'
import { ReportFigureFiles } from '@/components/ReportFigureFiles'
import { figureArtwork } from '@/lib/reportFigure'
import { planningFigure } from './planningFigure'
import { reportFormats, type ReportFormat } from './formats'

type Props = {
  datasets: readonly ReportDataset[]
  storageKey: string
  title: string
  context?: string
  settings?: ReactNode
  onInspect?: (datasetId: string, row: ReportRow) => void
  canInspect?: (datasetId: string) => boolean
  disabledReason?: string
}

function readPresets(key: string): ReportPreset[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(raw)
      ? raw.filter(
          (p) => typeof p?.name === 'string' && p.recipe?.version === 1 && typeof p.recipe.dataset === 'string',
        )
      : []
  } catch {
    return []
  }
}

/** Capture before a file picker opens. Only a toolkit chart from this designer is passed here. */
function snapshot(svg: SVGSVGElement | null) {
  if (!svg) return
  const image = svg.cloneNode(true) as SVGSVGElement
  const { width, height } = svg.viewBox.baseVal
  image.removeAttribute('style')
  image.setAttribute('width', String(width))
  image.setAttribute('height', String(height))
  image.querySelectorAll('title').forEach((el) => el.remove())
  for (const el of [image, ...image.querySelectorAll('*')]) {
    for (const attr of ['fill', 'stroke'])
      if (el.getAttribute(attr) === 'currentColor') el.setAttribute(attr, '#193940')
    for (const attr of ['class', 'tabindex', 'aria-label', 'role']) el.removeAttribute(attr)
  }
  return { svg: new XMLSerializer().serializeToString(image), width, height }
}
async function picture(copy: ReturnType<typeof snapshot>) {
  if (!copy) return
  const png = await rasterizeChart({ ...copy, blob: new Blob([copy.svg], { type: 'image/svg+xml' }) }, 'image/png')
  return { ...copy, bytes: new Uint8Array(await png.arrayBuffer()), format: 'png' as const }
}

function FileActions({
  result,
  getPlot,
  title,
  context,
  disabledReason,
}: Pick<Props, 'title' | 'context' | 'disabledReason'> & {
  result: ReportResult
  getPlot: () => SVGSVGElement | null
}) {
  const pickerPlot = useRef<ReturnType<typeof snapshot>>(undefined)
  const [format, setFormat] = useState<ReportFormat>('xlsx')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const portable = useMemo(() => planningFigure(result, title), [result, title])
  const [useFigure, setUseFigure] = useState(false)
  const type = reportFormats[format]
  const filename =
    titleFileStem(title, 'Report') + '-' + titleFileStem(result.dataset.label, 'Summary') + '.' + type.extension
  const disabled = pending || !!disabledReason
  function capture() {
    if (format === 'csv') return
    if (portable && useFigure && format !== 'xlsx') return figureArtwork(portable)
    return snapshot(getPlot())
  }
  async function build(copy: ReturnType<typeof snapshot>) {
    const [{ buildReportFile }, chart] = await Promise.all([import('./reportFiles'), picture(copy)])
    const file = await buildReportFile(
      { result, title, context, day: new Date().toISOString().slice(0, 10), chart },
      format,
    )
    return new Blob([typeof file === 'string' ? file : new Uint8Array(file)], { type: type.mime })
  }
  function save() {
    const copy = capture()
    return build(copy)
  }
  async function download() {
    setPending(true)
    setError('')
    try {
      downloadBlob(await save(), filename)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the report.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <SelectField
          label="Report format"
          hideLabel
          fieldClassName="flex-1 min-w-0 basis-44"
          className="h-8 w-full min-w-0 rounded-md border bg-background px-2 text-xs text-foreground"
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as ReportFormat)
            setError('')
          }}
        >
          {Object.entries(reportFormats).map(([id, t]) => (
            <option key={id} value={id}>
              {t.description} · .{t.extension}
            </option>
          ))}
        </SelectField>
        <InfoTip label="About report files">
          The pivot and chart use the filtered records. Select a value to inspect its sources. Excel includes these
          records and a summary snapshot. Supported groupings also get a native PivotTable. Word can include an
          independent copy of the workbook. Editing it leaves the Word table unchanged.
        </InfoTip>
        <SaveAsButton
          size="field"
          variant="outline"
          disabled={disabled}
          suggestedName={filename}
          fileType={type}
          rememberFolderAs="planning-reports"
          onClickCapture={() => {
            pickerPlot.current = capture()
          }}
          content={() => build(pickerPlot.current)}
        />
        <Button type="button" size="field" disabled={disabled} onClick={download}>
          <Download />
          {pending ? 'Building…' : 'Download'}
        </Button>
      </div>
      {portable && (
        <details>
          <summary className="cursor-pointer text-xs font-medium">Report figure · JSON, CSV, SVG or PNG</summary>
          <div className="mt-2 space-y-2">
            <ReportFigureFiles chart={portable} disabled={disabled} />
            <SelectField
              label="Figure in Word, PDF and HTML"
              value={useFigure ? 'graph' : 'snapshot'}
              onChange={(e) => setUseFigure(e.target.value === 'graph')}
            >
              <option value="snapshot">As shown in the designer</option>
              <option value="graph">Match the exported figure</option>
            </SelectField>
            <p className="text-xs text-muted-foreground">
              {portable.kind === 'xy'
                ? 'Open the JSON in BrandKit or NALS to edit the figure. '
                : 'The JSON preserves the statistical summary. '}
              Only plotted summaries are included.
            </p>
          </div>
        </details>
      )}
      {disabledReason && <InlineAlert tone="info">{disabledReason}</InlineAlert>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </div>
  )
}

/** Project policy and persistence stay in the host. Each page owns a separate preset library. */
export function PlanningReportDesigner({
  datasets,
  title,
  context,
  storageKey,
  settings,
  onInspect,
  canInspect,
  disabledReason,
}: Props) {
  const [presets, setPresets] = useState(() => readPresets(storageKey))
  const [warning, setWarning] = useState('')
  function store(next: ReportPreset[]) {
    setPresets(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setWarning('')
    } catch {
      setWarning('This browser could not keep the preset changes after closing this panel.')
    }
  }
  return (
    <div className="min-w-0 space-y-3">
      {settings}
      {warning && <InlineAlert tone="info">{warning}</InlineAlert>}
      <ReportDesigner
        datasets={datasets}
        presets={presets}
        onPresetsChange={store}
        onInspect={onInspect}
        canInspect={canInspect}
        renderActions={(result, getPlot) => (
          <FileActions
            title={title}
            context={context}
            disabledReason={disabledReason}
            result={result}
            getPlot={getPlot}
          />
        )}
      />
    </div>
  )
}
