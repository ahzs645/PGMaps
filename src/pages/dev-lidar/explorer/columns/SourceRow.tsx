import { useState } from 'react'
import { ArrowLeftRight, Boxes, Download, LocateFixed } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadBlob } from '@/lib/download'
import { RAMPS, type Ramp } from '../attributes'
import type { Cloud } from '../cloud'
import { ACTION, Interval, ScaleBar, Section, SELECT } from '../DisplayControls'
import { useRowOpen } from '../extras/rowFocus'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { productId, sourceCsv } from './sourceExport'
import type { SourceVoxelsData } from './sourceGrid'
import { SourceGridInfo } from './SourceGridInfo'
import { sourceRanges, type SourceFilter } from './sourceScene'
import { clampModes, countModes, sourceScale } from './sourceScale'
import { GAP_LIMIT, GAP_SCALE } from './useCubes'
import type { SourceLayer } from './useSourceLayer'

const NOTE = 'text-[11px] leading-4 text-muted-foreground'

export function SourceRow({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.source
  const [open, setOpen] = useRowOpen('source')
  const data = c.cloud.voxels
  if (!data) return null
  return (
    <li data-scene-layer="source">
      <LayerBranch
        name="Source voxels"
        title="Points per 0.5 m voxel, counted in the full survey"
        detail="full survey"
        icon={<Boxes className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={<LayerEye visible={layer.visible} label="Source voxels" onToggle={() => layer.show(!layer.visible)} />}
      >
        {open && <Settings cloud={c.cloud} data={data} layer={layer} />}
      </LayerBranch>
    </li>
  )
}

function Settings({ cloud, data, layer }: { cloud: Cloud; data: SourceVoxelsData; layer: SourceLayer }) {
  const { settings, change, view } = layer
  const { rendering, small, shading, mode, custom, ramp, reverse, filter } = settings
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const ranges = sourceRanges(data)
  const size = data.summary.voxel_size_m[0]
  const domain = mode === 'custom' ? (custom ?? ranges.full) : ranges[mode]
  const scale = sourceScale(domain, ramp, reverse, shading, mode)
  const filtered = !!(filter.counts || filter.starts)
  const empty = view?.indices.length === 0
  const narrow = (patch: Partial<SourceFilter>) => change({ filter: { ...filter, ...patch } })
  const everything = () => change({ filter: { counts: null, starts: null } })
  const save = async () => {
    if (!view || saving) return
    setError('')
    setSaving(true)
    try {
      downloadBlob(
        await sourceCsv(cloud, data, view.indices),
        '3dtrees-' + productId(cloud) + '-occupied-voxels' + (filtered ? '-filtered' : '') + '.csv',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download the counts.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="-ml-6 mb-2 rounded-md border bg-card">
      <Section title="Display">
        <SegmentedControl
          label="Draw source voxels as"
          size="sm"
          value={rendering}
          onChange={(rendering) => change({ rendering })}
          options={[
            { value: 'cubes', label: 'Cubes' },
            { value: 'centres', label: 'Centres' },
          ]}
        />
        {rendering === 'cubes' && (
          <ToggleRow
            label="Gaps between cubes"
            tone="teal"
            active={small}
            title={'Cubes at ' + num(GAP_SCALE * 100) + '% of their size, so returns inside them can be seen'}
            onClick={() => change({ small: !small })}
          />
        )}
        {view?.tooMany && (
          <p className={NOTE}>
            Centres are shown until the filters leave {num(GAP_LIMIT)} voxels or fewer. Gaps need more memory than whole
            cubes.
          </p>
        )}
        {empty && (
          <InlineAlert>
            No voxels match.{' '}
            <button type="button" className="underline" onClick={everything}>
              Show all voxels
            </button>
          </InlineAlert>
        )}
        {view && !empty && (
          <p className={NOTE} role="status">
            {num(view.indices.length)} of {num(data.ids.length)} occupied voxels · {num(view.points)} points
            {view.drawing && ' · drawing cubes…'}
          </p>
        )}
        {view && (
          <p className={NOTE}>
            {view.aligned
              ? 'Voxels stand on the 1 m terrain grid, at the heights of the returns.'
              : 'No matching terrain grid. Voxels keep their height above the terrain model and can sit off the returns.'}
          </p>
        )}
        <Button
          variant="outline"
          size="field"
          touchSize="default"
          className={ACTION + ' w-full'}
          disabled={!view || view.peak === null}
          onClick={() => change({ cell: view!.peak })}
        >
          <LocateFixed /> Inspect peak
        </Button>
      </Section>
      <Section title={'Points per ' + num(size, 2) + ' m voxel'}>
        <SegmentedControl
          value={shading}
          options={countModes}
          onChange={(shading) => change({ shading })}
          label="Point count colour scale"
          size="sm"
        />
        <SegmentedControl
          value={mode}
          options={clampModes}
          onChange={(mode) => change({ mode })}
          label="Point count colour limits"
          size="sm"
        />
        <div className="flex items-center gap-2">
          <StyledSelect
            aria-label="Voxel colour palette"
            className={SELECT + ' flex-1'}
            value={ramp}
            onChange={(e) => change({ ramp: e.target.value as Ramp })}
          >
            {Object.keys(RAMPS).map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </StyledSelect>
          <Button
            size="icon-field"
            variant="outline"
            aria-pressed={reverse}
            aria-label="Reverse voxel palette"
            onClick={() => change({ reverse: !reverse })}
          >
            <ArrowLeftRight />
          </Button>
        </div>
        <ScaleBar gradient={scale.gradient} domain={domain} />
        {mode === 'custom' && (
          <Interval
            domain={ranges.full}
            value={custom}
            onChange={(custom) => change({ custom })}
            step={1}
            label="Colour limits"
          />
        )}
        <p className={NOTE}>
          {shading === 'log10' && 'Log₁₀ shading. Labels and filters use point counts. '}
          {mode === 'percentile' || mode === 'central'
            ? 'Colours saturate at the ' +
              (mode === 'central' ? '5th' : '1st') +
              ' and 95th percentiles of every occupied voxel.'
            : mode === 'full'
              ? 'Colours span every occupied count.'
              : 'Colour limits change shading only. Use the filters to hide voxels.'}
        </p>
      </Section>
      <Section
        title="Visible voxels"
        action={
          <Button
            size="field"
            variant="ghost"
            touchSize="default"
            className={ACTION}
            disabled={!filtered}
            onClick={everything}
          >
            Clear filters
          </Button>
        }
      >
        <Interval
          domain={ranges.full}
          values={data.counts}
          value={filter.counts}
          onChange={(counts) => narrow({ counts })}
          step={1}
          label="Points per voxel"
        />
        <Interval
          domain={ranges.height}
          value={filter.starts}
          onChange={(starts) => narrow({ starts })}
          step={size}
          unit="m"
          label="Band starts above DTM"
        />
        <p className={NOTE}>
          Each band extends {num(size, 2)} m above its start. Use the same start twice for a single slice. Filters on
          the returns do not change these counts.
        </p>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION + ' w-full'}
          disabled={!view || empty || saving}
          onClick={() => void save()}
        >
          <Download />
          {saving ? 'Preparing…' : 'Counts CSV'}
        </Button>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </Section>
      <SourceGridInfo cloud={cloud} summary={data.summary} />
    </div>
  )
}
