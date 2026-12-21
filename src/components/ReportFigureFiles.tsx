import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { titleFileStem } from '@/lib/documentTitle'
import { downloadBlob } from '@/lib/download'
import { figureFile, figureTypes, type PortableFigure, type FigureFormat } from '@/lib/reportFigure'

/** Save the same immutable selection as portable data or finished artwork. */
export function ReportFigureFiles({
  chart,
  fr = false,
  fileName,
  disabled = false,
}: {
  chart: PortableFigure
  fr?: boolean
  fileName?: (format: FigureFormat) => string
  disabled?: boolean
}) {
  const [format, setFormat] = useState<FigureFormat>('json')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const fileType = figureTypes[format]
  const name =
    fileName?.(format) ??
    titleFileStem(chart.options.title || chart.source || '', 'Figure') +
      (format === 'json' ? '.graph-kit' : '') +
      '.' +
      fileType.extension
  async function download() {
    setPending(true)
    setError('')
    try {
      downloadBlob(await figureFile(chart, format), name)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Figure export failed.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <SelectField
          label={fr ? 'Format du graphique' : 'Figure format'}
          hideLabel
          fieldClassName="min-w-0 flex-1 basis-36"
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as FigureFormat)
            setError('')
          }}
        >
          <option value="json">
            {chart.kind === 'xy' ? (fr ? 'Graphique modifiable' : 'Editable chart') : 'Figure data'} · JSON
          </option>
          <option value="svg">{fr ? 'Graphique vectoriel' : 'Vector figure'} · SVG</option>
          <option value="pdf">{fr ? 'Document vectoriel' : 'Vector document'} · PDF</option>
          <option value="png">Image · PNG</option>
          <option value="csv">{fr ? 'Données' : 'Data'} · CSV</option>
        </SelectField>
        <SaveAsButton
          size="field"
          variant="outline"
          suggestedName={name}
          fileType={fileType}
          disabled={disabled || pending}
          content={() => figureFile(chart, format)}
          rememberFolderAs="report-figures"
        >
          {fr ? 'Enregistrer sous…' : 'Save as…'}
        </SaveAsButton>
        <Button type="button" size="field" variant="outline" disabled={disabled || pending} onClick={download}>
          <Download />
          {fr ? 'Télécharger' : 'Download figure'}
        </Button>
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </div>
  )
}
