import { useEffect, useMemo, useState } from 'react'
import { Mountain } from 'lucide-react'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import type { BBox } from '../types'
import { ROOF_BOUNDS } from '../data'
import { exampleSurface, loadSurface, SOURCE_LABELS, type SourceKind, type Surface } from './sources'

type FileRequest = { file: File; datum: string }
type SourceResult = { request: object; surface?: Surface; progress?: string; error?: string }

/** Async results belong to the exact source and extent that requested them. */
export function useSurface(active: boolean, [w, s, e, n]: BBox) {
  const [selectedKind, setKind] = useState<SourceKind>()
  const onCampus = w < ROOF_BOUNDS[2] && s < ROOF_BOUNDS[3] && e > ROOF_BOUNDS[0] && n > ROOF_BOUNDS[1]
  const kind = selectedKind ?? (onCampus ? 'plots' : 'demo')
  const [upload, setUpload] = useState<FileRequest | null>(null)
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState<SourceResult>()
  const bounds = useMemo<BBox>(() => [w, s, e, n], [w, s, e, n])
  const demo = useMemo(() => exampleSurface(bounds), [bounds])
  const extent = kind === 'regional' || kind === 'streets' ? bounds : null
  const request = useMemo(() => ({ kind, extent, upload, retry, id: Symbol(kind) }), [kind, extent, upload, retry])
  const result = state?.request === request ? state : null
  const ready = !!(result?.surface || result?.error)
  const needsFile = kind === 'geotiff' && !upload

  useEffect(() => {
    if (!active || ready || request.kind === 'demo' || needsFile) return
    const controller = new AbortController()
    const { signal } = controller
    const progress = (message: string) => {
      if (!signal.aborted) setState({ request, progress: message })
    }
    const task = loadSurface(request, signal, progress)
    void task.then(
      (surface) => {
        if (!signal.aborted) setState({ request, surface })
      },
      (error) => {
        if (!signal.aborted)
          setState({ request, error: error instanceof Error ? error.message : 'Unable to read terrain.' })
      },
    )
    return () => controller.abort()
  }, [request, active, ready, needsFile])

  const surface = kind === 'demo' ? demo : result?.surface
  const loading = !surface && !needsFile && !result?.error
  const choose = (kind: SourceKind) => {
    setKind(kind)
    setUpload(null)
    setState(undefined)
  }
  return {
    surface,
    // Associate display settings with this source without retaining the previous raster or file.
    sourceId: request.id,
    sourcePanel: (
      <SidebarSection title="Terrain source" icon={Mountain} className="space-y-2.5">
        <SelectField
          label="Elevation source"
          aria-label="Elevation source"
          hideLabel
          value={kind}
          onChange={(e) => choose(e.target.value as SourceKind)}
        >
          {Object.entries(SOURCE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {kind === 'geotiff' && <RasterInput defaultDatum={upload?.datum} onFile={setUpload} />}
        {surface?.warning && (
          <InlineAlert tone={kind === 'regional' ? 'warning' : 'info'}>{surface.warning}</InlineAlert>
        )}
        {surface && kind !== 'demo' && (
          <p className="break-words text-xs leading-5 text-muted-foreground">
            {surface.name} · {surface.datum}
          </p>
        )}
        {(kind === 'regional' || kind === 'streets') && (
          <div className="flex flex-wrap gap-2">
            <ExternalLink href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</ExternalLink>
            {kind === 'streets' && (
              <ExternalLink href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</ExternalLink>
            )}
          </div>
        )}
        {loading && (
          <InlineAlert loading>
            {result?.progress ?? 'Reading terrain…'}{' '}
            <TextButton onClick={() => setState({ request, error: 'Terrain loading cancelled.' })}>Cancel</TextButton>
          </InlineAlert>
        )}
        {result?.error && (
          <InlineAlert tone="error">
            {result.error} <TextButton onClick={() => setRetry((value) => value + 1)}>Retry</TextButton>
          </InlineAlert>
        )}
      </SidebarSection>
    ),
  }
}

function RasterInput({ defaultDatum, onFile }: { defaultDatum?: string; onFile: (file: FileRequest) => void }) {
  const [datum, setDatum] = useState(defaultDatum ?? '')
  return (
    <>
      <FormField
        label="Vertical datum of the elevation values (metres)"
        description={
          defaultDatum && defaultDatum !== datum.trim() ? 'Reopen the file to use the new datum.' : undefined
        }
      >
        <input
          className={FORM_INPUT_CLASS}
          type="text"
          maxLength={300}
          placeholder="e.g. CGVD2013"
          value={datum}
          onChange={(e) => setDatum(e.target.value)}
        />
      </FormField>
      <FormField
        label="Open elevation GeoTIFF"
        description="Choose a north-up, single-band file in metres overlapping the site. Maximum 64 MB and 4,194,304 cells. Processing stays in this tab."
      >
        <input
          type="file"
          className="w-full text-xs"
          accept=".tif,.tiff,image/tiff"
          disabled={!datum.trim()}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onFile({ file, datum: datum.trim() })
            e.target.value = ''
          }}
        />
      </FormField>
    </>
  )
}
