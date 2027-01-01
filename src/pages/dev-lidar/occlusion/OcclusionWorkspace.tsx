import { useAtom } from '@effect/atom-react'
import { Download, FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows, MapSwatch, SidebarSection } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { downloadBlob } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
import { useRead } from '@/lib/state/web/hooks'
import { exportParts } from '../../../../crates/lidar-occlusion/web/export.mjs'
import notices from '../../../../crates/lidar-occlusion/pkg/NOTICE.txt?url'
import { LidarToolLayout } from '../LidarToolLayout'
import { useImportSession } from '../imports/session'
import { occlusionInputAtom, occlusionReadAtom } from '../state/web/occlusion'
import { classes, examplePlot, importedPlot, trackRms, type Plot } from './plot'
import { SliceView } from './SliceView'

const outputs = [
  ['track', 'Sensor track', 'csv'],
  ['beams', 'Pulse paths', 'csv'],
  ['voxels', 'Voxel grid', 'json'],
] as const
const count = (n: number) => n.toLocaleString(DEFAULT_LOCALE)

function Results({ plot }: { plot: Plot }) {
  const traced = plot.beams.length / 10
  const skipped = plot.groups - traced
  return (
    <>
      <SidebarSection title="Reconstruction">
        <KeyValueRows
          size="sm"
          rows={[
            { label: 'Retained returns', value: count(plot.returns) },
            { label: 'Pulses traced', value: count(traced) + ' / ' + count(plot.groups) },
            { label: 'Invalid groups', value: count(plot.incomplete) },
            { label: 'Sensor estimates', value: count(plot.track.length / 8) },
            { label: 'RMS line offset', value: trackRms(plot.track).toFixed(3) + ' m' },
          ]}
        />
        {skipped > 0 && (
          <InlineAlert tone="warning" className="mt-2">
            {count(skipped)} groups could not be traced. Their hits remain visible without inferred paths or shadows.
          </InlineAlert>
        )}
      </SidebarSection>
      <SidebarSection title="Whole volume" subtitle={plot.shape.join(' × ') + ' voxels'}>
        <div className="space-y-2">
          {classes.map(({ label, color, meaning }, i) => (
            <div className="flex items-start gap-2 text-xs" key={label}>
              <MapSwatch color={color} className="mt-0.5" />
              <div className="flex-1">
                {label}
                <div className="text-muted-foreground">{meaning}</div>
              </div>
              <span className="tabular-nums">{((100 * plot.counts[i]) / plot.cells.length).toFixed(1)}%</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Shadows extend to a flat floor at Z = {plot.origin[2].toFixed(2)} m unless the last hit is ground or water. On
          slopes this can include underground cells. Empty cells may still contain vegetation.
        </p>
      </SidebarSection>
      <SidebarSection title="Export">
        <div className="space-y-2">
          {outputs.map(([kind, description, extension]) => {
            const mime = extension === 'csv' ? 'text/csv' : 'application/json'
            const name = 'occlusion-' + kind + '.' + extension
            const content = () => new Blob(exportParts(plot, kind), { type: mime })
            return (
              <div className="flex flex-wrap gap-2" key={kind}>
                <Button variant="outline" size="sm" onClick={() => downloadBlob(content(), name)}>
                  <Download aria-hidden="true" className="size-4" />
                  {description} {extension.toUpperCase()}
                </Button>
                <SaveAsButton
                  size="sm"
                  aria-label={'Save ' + description.toLowerCase() + ' as'}
                  suggestedName={name}
                  fileType={{ description, extension, mime }}
                  content={content}
                />
              </div>
            )
          })}
        </div>
      </SidebarSection>
    </>
  )
}

export default function OcclusionWorkspace() {
  const [ask, setAsk] = useAtom(occlusionInputAtom)
  const imported = importedPlot(useImportSession().point)
  const { data, loading, error, retry } = useRead(occlusionReadAtom)
  // The runtime keeps a previous success during a read. Never show or export
  // that plot under the next file's name or the next voxel size.
  const plot = loading || error ? undefined : data
  const source = ask.file?.name ?? 'Simulated forest · 64 × 16 m'
  const sidebar = (
    <>
      <SidebarSection title="Point cloud">
        <p className="mb-2 break-words text-sm font-medium">{source}</p>
        <div className="flex flex-wrap gap-2">
          <FileButton
            label="Choose occlusion plot"
            accept=".las,.laz"
            variant="default"
            onFiles={(files) => setAsk({ ...ask, file: files[0] })}
          >
            <FolderOpen aria-hidden="true" className="size-4" />
            Open LAS / LAZ
          </FileButton>
          <Button size="sm" variant="outline" onClick={() => setAsk(examplePlot)}>
            Example plot
          </Button>
          {imported && imported !== ask.file && (
            <Button
              size="sm"
              variant="outline"
              title={imported.name}
              onClick={() => setAsk({ ...ask, file: imported })}
            >
              Use imported scan
            </Button>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Choose a local plot up to 32 MiB and 500,000 returns. Use original projected metres, GPS time and complete
          return numbers. Files stay in this browser.
        </p>
      </SidebarSection>
      <SidebarSection title="Analysis">
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="Voxel size"
            value={String(ask.size)}
            onValueChange={(v) => setAsk({ ...ask, size: Number(v) })}
          >
            {[0.25, 0.5, 1, 2, 5].map((n) => (
              <option key={n} value={String(n)}>
                {n} m
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Fit window"
            value={String(ask.seconds)}
            onValueChange={(v) => setAsk({ ...ask, seconds: Number(v) })}
          >
            {[10, 25, 50, 100, 250].map((n) => (
              <option key={n} value={String(n / 1000)}>
                {n} ms
              </option>
            ))}
          </SelectField>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Each sensor fit needs four or more multi-return pulses from different directions. A longer window can include
          more pulses and more sensor motion.
        </p>
      </SidebarSection>
      {plot && <Results plot={plot} />}
      <SidebarSection title="Method">
        <p className="text-xs text-muted-foreground">
          This experimental model estimates sensor positions from the first and last returns, then traces straight
          beams. The line offset measures agreement with the fit. Check positions against a recorded track before
          assessing a survey.
        </p>
        <a className="mt-2 inline-block text-xs underline" target="_blank" rel="noreferrer" href={notices}>
          Software licences
        </a>
      </SidebarSection>
    </>
  )
  return (
    <LidarToolLayout
      toolId="occlusion"
      label="Canopy occlusion"
      sidebar={sidebar}
      mobilePeekSubtitle={source}
      reserveMobileSheet
    >
      {loading && (
        <InlineAlert loading className="m-4 max-md:mt-[var(--pgmaps-toolbar-top)]">
          Estimating sensor positions and tracing pulses…
        </InlineAlert>
      )}
      {error && (
        <div className="m-4 space-y-3 max-md:mt-[var(--pgmaps-toolbar-top)]">
          <InlineAlert tone="error">{error}</InlineAlert>
          <Button size="sm" variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
      {plot && <SliceView plot={plot} />}
    </LidarToolLayout>
  )
}
