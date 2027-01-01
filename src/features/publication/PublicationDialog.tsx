import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { PicturePreview } from '@/components/ui/picture-preview'
import { useIsMobile } from '@/hooks/useIsMobile'
import { acceptsContext } from './designs'
import { FORMATS, type ExportFormat } from './download'
import { defaultOptions, readTemplate, PAGES, type FigureOptions, type PublicationSource } from './model'
import { PublicationSettings } from './PublicationSettings'
import { useFigure } from './useFigure'
import type { Draft } from './usePublicationMaps'

function PreviewImage({ svg, resetKey }: { svg?: string; resetKey: string }) {
  const [image, setImage] = useState<{ svg: string; url: string; blob: Blob }>()
  useEffect(() => {
    if (!svg) return
    // Allocate large, raster-backed SVGs only after commit and release each replaced URL.
    const blob = new Blob([svg], { type: 'image/svg+xml' })
    const url = URL.createObjectURL(blob)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setImage({ svg, url, blob })
    return () => URL.revokeObjectURL(url)
  }, [svg])
  // Keep the viewer's zoom through a redraw, but never show the previous result while waiting.
  return image ? (
    <PicturePreview
      title="Publication map"
      src={image.url}
      open={image.blob}
      resetKey={resetKey}
      className={image.svg === svg ? 'h-[42dvh] md:h-[55dvh]' : 'hidden'}
      stageClassName="bg-muted"
    />
  ) : null
}

/** Load only the PGMaps settings. Native QGIS templates may contain expressions and external assets. */
function settingsFromQpt(text: string) {
  if (!/<!DOCTYPE|<!ENTITY/i.test(text)) {
    const doc = new DOMParser().parseFromString(text, 'application/xml')
    const value = doc
      .querySelector('Layout > customproperties > Option > Option[name="pgmaps/publication"]')
      ?.getAttribute('value')
    if (value && !doc.querySelector('parsererror')) return value
  }
  throw Error('This QPT has no PGMaps settings. Apply a native print template to the exported project in QGIS.')
}

interface Props {
  sources: PublicationSource[]
  draft: Draft
  setDraft: (draft: Draft) => void
  onClose: () => void
}

export default function PublicationDialog({ sources, draft, setDraft, onClose }: Props) {
  const mobile = useIsMobile()
  const [format, setFormat] = useState<ExportFormat>('qgz')
  const [message, setMessage] = useState('')
  const [reused, setReused] = useState(false)
  const templateInput = useRef<HTMLInputElement>(null)
  const { layerId, contextId, options: o } = draft
  const source = sources.find((s) => s.id === layerId)
  const context = sources.find((s) => s.id === contextId)
  const request = useMemo(
    () =>
      source && (!contextId || context)
        ? { source, options: o, context, reliefFile: draft.reliefFile, uploads: draft.media }
        : undefined,
    [source, o, contextId, context, draft.reliefFile, draft.media],
  )
  const { figure, error, busy, save } = useFigure(request)
  const isSurface = o.method === 'idw' || o.method === 'kde'
  const formats: Record<ExportFormat, string> = mobile
    ? {
        qgz: 'QGIS (.qgz)',
        svg: 'Vector (.svg)',
        png: 'Image (.png)',
        pdf: 'Vector PDF',
        'pdf-raster': 'Raster PDF',
        qpt: 'Layout (.qpt)',
        json: 'Template (.json)',
        data: isSurface ? 'GeoTIFF' : 'GeoJSON',
        zip: 'Bundle (.zip)',
      }
    : { ...FORMATS, data: isSurface ? 'Surface (.tif)' : 'Map data (.geojson)' }
  // On phones the preview scrolls out of view while editing settings.
  const footerError = message || (mobile && error)
  const paper = figure ?? PAGES[o.page]
  const update = (patch: Partial<FigureOptions>) => {
    setMessage('')
    setDraft({ ...draft, options: { ...o, ...patch } })
  }
  const selectTemplate = async (file: File) => {
    if (!source) return
    try {
      if (file.size > 1_000_000) throw Error('Choose a settings file under 1 MB.')
      const text = await file.text()
      const options = readTemplate(file.name.toLowerCase().endsWith('.qpt') ? settingsFromQpt(text) : text, source)
      setDraft({
        layerId,
        options,
        contextId: acceptsContext(options.design, context) ? contextId : undefined,
      })
      setMessage('')
      setReused(true)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'This template could not be loaded.')
    }
  }
  const download = async () => {
    setMessage('')
    try {
      await save(format)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to export this figure.')
    }
  }
  return (
    <DialogShell
      title="Publication map"
      subtitle="Create a print figure or an editable QGIS project from filtered data."
      size="xl"
      onClose={onClose}
      bodyClassName="workspace-sm:p-4"
      contentProps={{ 'data-publication-map': true }}
      footer={
        <>
          {footerError && (
            <InlineAlert tone="error" className="mb-2 max-h-[20dvh] overflow-y-auto break-words">
              {footerError}
            </InlineAlert>
          )}
          <div className="flex items-center gap-2">
            <input
              ref={templateInput}
              className="sr-only"
              tabIndex={-1}
              type="file"
              aria-label="Load PGMaps template"
              accept=".json,.qpt"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void selectTemplate(file)
              }}
            />
            <Button
              variant="outline"
              size={mobile ? 'icon' : 'default'}
              aria-label="Load template"
              title="Load template"
              disabled={!source || busy}
              onClick={() => templateInput.current?.click()}
            >
              <Upload className="size-4" />
              {!mobile && 'Load template'}
            </Button>
            <SelectField
              fieldClassName="min-w-0 flex-1 sm:ml-auto sm:max-w-xs"
              label="Export format"
              hideLabel
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
            >
              {Object.entries(formats).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </SelectField>
            <Button className="px-3 md:px-4" disabled={!figure || busy} onClick={() => void download()}>
              {!mobile && <Download className="size-4" />}
              {busy ? 'Saving…' : 'Download'}
            </Button>
          </div>
        </>
      }
    >
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(240px,0.9fr)_minmax(0,1.9fr)]">
        <section
          className="order-first min-w-0 space-y-3 md:sticky md:top-0 md:order-last md:self-start"
          aria-label="Print preview"
        >
          {reused && (
            <InlineAlert title="Template settings loaded">
              Check the title, credit and fields for this dataset. Layer styles and context come from this workspace.
              Native QGIS layout edits stay in QGIS.
            </InlineAlert>
          )}
          {!error && <PreviewImage svg={figure?.svg} resetKey={`${layerId}:${o.design}:${o.page}`} />}
          {error ? (
            !mobile && (
              <InlineAlert tone="error" title="Check map settings">
                {error}
              </InlineAlert>
            )
          ) : figure ? (
            <>
              <p role="status" className="text-xs leading-5 text-muted-foreground">
                {figure.analysis.count.toLocaleString()} features · EPSG:{figure.analysis.epsg} ·{' '}
                {+paper.width.toFixed(2)} × {+paper.height.toFixed(2)} mm
                {format === 'png' || format === 'pdf-raster'
                  ? ` · ${Math.ceil((paper.width * o.dpi) / 25.4)} × ${Math.ceil((paper.height * o.dpi) / 25.4)} px`
                  : ''}
              </p>
              {figure.study && (
                <div className="space-y-1 text-xs leading-5 text-muted-foreground">
                  <p>{figure.study.note}</p>
                  <p>Keep the caption with this figure. The ZIP includes the caption, editable data and SVG.</p>
                </div>
              )}
              {figure.warnings.length > 0 && (
                <InlineAlert tone="warning" title="Review before publishing">
                  <ul className="space-y-1">
                    {figure.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </InlineAlert>
              )}
            </>
          ) : (
            <InlineAlert loading title="Rendering print preview" />
          )}
          <p className="text-xs leading-5 text-muted-foreground">
            {format === 'qgz' || format === 'zip'
              ? figure?.study
                ? 'Includes the filtered data and attributes. In QGIS, Publication map is editable. Research figure holds an SVG snapshot of this preview.'
                : 'Includes the filtered data and attributes. Open the project in QGIS and choose Layout Manager → Publication map.'
              : format === 'qpt'
                ? 'Use this layout in the matching QGIS project. Load template reads its embedded PGMaps settings.'
                : format === 'json'
                  ? 'Saves settings and credits only. Reload with a layer that has matching fields.'
                  : format === 'data'
                    ? 'Includes the calculated layer and its attributes.'
                    : format === 'pdf'
                      ? 'Text and paths stay editable. Density and temperature grids retain their original pixel size.'
                      : 'The figure uses the selected layers. Web basemaps are excluded.'}
          </p>
        </section>
        <section className="min-w-0 space-y-3" aria-label="Map settings">
          <SelectField
            label="Source layer"
            value={layerId}
            onChange={(e) => {
              const next = sources.find((s) => s.id === e.target.value)!
              setDraft({ layerId: next.id, options: defaultOptions(next) })
              setReused(false)
              setMessage('')
            }}
          >
            {sources.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name} ({s.features.length.toLocaleString()}){s.hidden ? ' · hidden' : ''}
              </option>
            ))}
          </SelectField>
          {source && (
            <PublicationSettings
              source={source}
              sources={sources}
              draft={draft}
              setDraft={setDraft}
              update={update}
              autoDistance={figure?.analysis.distance}
              onStyleChange={() => {
                setReused(false)
                setMessage('')
              }}
            />
          )}
        </section>
      </div>
    </DialogShell>
  )
}
