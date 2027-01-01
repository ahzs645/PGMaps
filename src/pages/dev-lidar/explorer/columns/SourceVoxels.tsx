import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Boxes, Download, ImageDown, LocateFixed, RotateCcw } from 'lucide-react'
import { PointScene, type PointSceneHandle, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadBlob } from '@/lib/download'
import { RAMPS, type Ramp } from '../attributes'
import type { Cloud } from '../cloud'
import { savePanelSession, type PanelSession } from '../panelSession'
import { ACTION, Interval, ScaleBar, Section, SELECT } from '../DisplayControls'
import { HOME, VIEWS, num } from '../viewState'
import { sourceCsv, sourcePng, productId } from './sourceExport'
import type { SourceVoxelsData } from './sourceGrid'
import { SourceGridInfo } from './SourceGridInfo'
import { SourceInspection } from './SourceInspection'
import { addressIndex, sourceGeometry, sourceRanges, type SourceFilter } from './sourceScene'
import { clampModes, countModes, sourceScale } from './sourceScale'
import { overlayEdgeFactor, overlayFrame, sampleOverlay, type OverlayStyle } from './sampleOverlay'
import { encodeSourceSettings, readSourceSettings, type SourceSettings } from './sourceSettings'

interface Props {
  cloud: Cloud
  onSample: () => void
  session?: PanelSession
}

const unrestricted: SourceFilter = { counts: null, starts: null }

/** Keep exact pan offsets and inactive custom limits in memory, apart from the shareable view. */
class Snapshot {
  constructor(
    readonly plot: string,
    readonly settings: SourceSettings,
  ) {}
}

function Product({ cloud, data, onSample, session }: Props & { data: SourceVoxelsData }) {
  const scene = useRef<PointSceneHandle>(null)
  const sidebar = useRef<HTMLElement>(null)
  const [settings, setSettings] = useState(() =>
    session?.local instanceof Snapshot && session.local.plot === cloud.id
      ? session.local.settings
      : readSourceSettings(cloud, session?.initialHash ?? ''),
  )
  useLayoutEffect(() => {
    if (!session) return
    savePanelSession(session, new Snapshot(cloud.id, settings), encodeSourceSettings(cloud, settings))
  }, [cloud, session, settings])
  const { camera, ramp, reverse, mode, shading, custom, filter, dots, cell, rendering } = settings
  const patch = (next: Partial<SourceSettings>) => setSettings((s) => ({ ...s, ...next }))
  const setCamera = (camera: SceneCamera) => patch({ camera })
  const centres = rendering === 'centres'
  const [saving, setSaving] = useState<'csv' | 'png' | null>(null)
  const [error, setError] = useState('')
  const deferred = useDeferredValue(filter)
  // Apply a requested slice with its top camera, avoiding a redraw of the full volume.
  const applied = filter.starts && filter.starts[0] === filter.starts[1] ? filter : deferred
  const ranges = useMemo(() => sourceRanges(data), [data])
  const domain = mode === 'custom' ? (custom ?? ranges.full) : ranges[mode]
  const scale = useMemo(() => sourceScale(domain, ramp, reverse, shading, mode), [domain, ramp, reverse, shading, mode])
  const geometry = useMemo(() => sourceGeometry(data, applied, scale), [data, applied, scale])
  const { indices, points, voxelSize: size } = geometry
  const picked = cell === null ? -1 : addressIndex(data.ids, cell, indices)
  const selected = picked >= 0 ? picked : null
  const frame = useMemo(() => overlayFrame(cloud), [cloud])
  const overlay = useMemo(() => frame && sampleOverlay(frame, indices, dots), [frame, indices, dots])
  // Sparse slices can have sub-pixel cubes on phones. Keep dots small until the user zooms in.
  const dotSize = overlay || centres ? Math.min(6, Math.max(1.4, 1.6 * Math.sqrt(camera.zoom))) : undefined
  const overlayLabel = overlay ? (dots === 'rgb' ? 'RGB' : 'White') + ' sample · ' + num(overlay.count) : undefined
  const overlayNote =
    overlayLabel &&
    overlayLabel +
      ' dots at visible cells · ' +
      (centres ? 'voxel centres' : 'cubes drawn at ' + num(overlayEdgeFactor * 100) + '% size') +
      ' · source counts only'
  const total = data.ids.length
  const view =
    Object.entries(VIEWS).find(([, v]) => v.azimuth === camera.azimuth && v.elevation === camera.elevation)?.[0] ??
    'Custom'
  const updating = applied !== filter
  const visible = indices.length > 0
  const filtered = !!(filter.counts || filter.starts)
  const [min, max] = applied.counts ?? ranges.full
  const [low, high] = applied.starts ?? ranges.height
  const scope = num(indices.length) + ' of ' + num(total) + ' occupied voxels · ' + num(points) + ' points'
  const limits =
    num(size, 2) +
    (centres ? ' m voxel centres · ' : ' m cubes · ') +
    num(min) +
    '–' +
    num(max) +
    ' points per voxel · ' +
    num(low, 2) +
    ' to <' +
    num(high + size, 2) +
    ' m above DTM'
  const update = (filter: SourceFilter) => patch({ filter, cell: null })
  const setSelected = (index: number | null) => patch({ cell: index === null ? null : data.ids[indices[index]] })
  const pick = (index: number | null) => {
    if (updating) return
    setSelected(index)
    if (index !== null) sidebar.current?.scrollTo({ top: 0 })
  }
  const save = async (kind: 'png' | 'csv') => {
    if (!visible || updating || saving) return
    setError('')
    setSaving(kind)
    try {
      const image = scene.current
      if (kind === 'png' && !image) throw Error('The scene is still loading.')
      const blob =
        kind === 'png'
          ? await sourcePng(await image!.capture(), cloud, scale, scope, limits, overlayNote)
          : await sourceCsv(cloud, data, indices)
      downloadBlob(
        blob,
        '3dtrees-' + productId(cloud) + '-occupied-voxels' + (filtered ? '-filtered' : '') + '.' + kind,
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download this view.')
    } finally {
      setSaving(null)
    }
  }
  const disabled = !visible || updating || !!saving
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
      <aside
        aria-label="Published voxel controls"
        ref={sidebar}
        className="order-2 h-[45%] shrink-0 overflow-y-auto overscroll-contain border-t bg-background md:order-1 md:h-auto md:w-[300px] md:border-r md:border-t xl:w-[324px]"
      >
        {selected !== null && selected < indices.length && (
          <SourceInspection
            data={data}
            display={selected}
            indices={indices}
            pick={setSelected}
            sliced={low === high}
            slice={(start) => {
              update({ ...filter, starts: start === null ? null : [start, start] })
              if (start !== null) setCamera(VIEWS.Top)
            }}
          />
        )}
        <Section
          title="Occupied voxels"
          action={
            <span className="rounded bg-teal-50 px-2 py-1 text-[10px] font-medium text-teal-900 dark:bg-teal-900 dark:text-teal-100">
              Full survey
            </span>
          }
        >
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {cloud.label} · {num(size, 2)} m source grid above the terrain model. Sample filters are separate.
          </p>
          <SegmentedControl<SourceSettings['rendering']>
            label="Voxel rendering"
            size="sm"
            value={rendering}
            onChange={(rendering) => patch({ rendering })}
            options={[
              { value: 'cubes', label: 'Cubes' },
              { value: 'centres', label: 'Centres' },
            ]}
          />
          {centres && (
            <p className="text-[11px] text-muted-foreground">
              One count-coloured dot per visible voxel for faster drawing. Counts stay unchanged.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="field" touchSize="default" className={ACTION} onClick={() => onSample()}>
              <Boxes /> Sample grid
            </Button>
            <Button
              variant="outline"
              size="field"
              touchSize="default"
              className={ACTION}
              disabled={!visible || updating}
              onClick={() => pick(geometry.peak)}
            >
              <LocateFixed /> Inspect peak
            </Button>
          </div>
          {frame ? (
            <div className="space-y-1.5 border-t pt-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="font-medium">Sample overlay</span>
                <SegmentedControl<OverlayStyle>
                  label="Sample overlay"
                  size="sm"
                  fullWidth={false}
                  value={dots}
                  onChange={(dots) => patch({ dots })}
                  options={[
                    { value: 'off', label: 'Off' },
                    { value: 'rgb', label: 'RGB', disabled: !frame.rgb },
                    { value: 'white', label: 'White' },
                  ]}
                />
              </div>
              {dots !== 'off' && (
                <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
                  {overlay ? (
                    <>
                      <p>
                        {num(overlay.count)} of {num(frame.xy.length / 2)} sample positions fall in visible cells after
                        subtracting the 1 m terrain residual. A dot selects the cell at its location. Individual
                        contributions are unverified.
                      </p>
                      {!centres && (
                        <p>
                          Cubes draw at {num(overlayEdgeFactor * 100)}% size to reveal dots. For faster drawing, choose
                          Centres or narrow the filters.
                        </p>
                      )}
                    </>
                  ) : (
                    <p>No registered sample positions in visible cells.</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Sample overlay needs precise XY and a matching 1 m terrain grid.
            </p>
          )}
        </Section>
        <Section title={'Points per ' + num(size, 2) + ' m voxel'}>
          <SegmentedControl
            value={shading}
            options={countModes}
            onChange={(shading) => patch({ shading })}
            label="Point count colour scale"
            size="sm"
          />
          <SegmentedControl
            value={mode}
            options={clampModes}
            onChange={(mode) => patch({ mode })}
            label="Point count colour limits"
            size="sm"
          />
          <div className="flex items-center gap-2">
            <StyledSelect
              aria-label="Voxel colour palette"
              className={SELECT + ' flex-1'}
              value={ramp}
              onChange={(e) => patch({ ramp: e.target.value as Ramp })}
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
              onClick={() => patch({ reverse: !reverse })}
            >
              <ArrowLeftRight />
            </Button>
          </div>
          <ScaleBar gradient={scale.gradient} domain={domain} />
          {mode === 'custom' && (
            <Interval
              domain={ranges.full}
              value={custom}
              onChange={(custom) => patch({ custom })}
              step={1}
              label="Colour limits"
            />
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {shading === 'log10' && 'Log₁₀ shading. Labels and filters use point counts. '}
            {mode === 'percentile' || mode === 'central'
              ? 'Colours saturate at the ' +
                (mode === 'central' ? '5th' : '1st') +
                ' and 95th percentiles across all occupied source voxels.'
              : mode === 'full'
                ? 'Colours span every occupied count in the source grid.'
                : 'Colour limits control shading only. Use the filters below to hide voxels.'}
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
              onClick={() => update(unrestricted)}
            >
              Clear filters
            </Button>
          }
        >
          <Interval
            domain={ranges.full}
            values={data.counts}
            value={filter.counts}
            onChange={(counts) => update({ ...filter, counts })}
            step={1}
            label="Points per voxel"
          />
          <Interval
            domain={ranges.height}
            value={filter.starts}
            onChange={(starts) => update({ ...filter, starts })}
            step={size}
            unit="m"
            label="Band starts above DTM"
          />
          <p className="text-[11px] text-muted-foreground">
            Each band extends {num(size, 2)} m above its start. Set both limits to the same start for a single slice.
          </p>
        </Section>
        <Section title="Export visible voxels">
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="field"
              variant="outline"
              touchSize="default"
              className={ACTION}
              disabled={disabled}
              onClick={() => void save('csv')}
            >
              <Download />
              {saving === 'csv' ? 'Preparing…' : 'Counts CSV'}
            </Button>
            <Button
              size="field"
              variant="outline"
              touchSize="default"
              className={ACTION}
              disabled={disabled}
              onClick={() => void save('png')}
            >
              <ImageDown />
              {saving === 'png' ? 'Preparing…' : 'Scene PNG'}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            CSV includes {num(indices.length)} occupied cell centres, height intervals and original counts.
            {overlay && ' The PNG includes sample dots. Counts and CSV use only source voxels.'}
          </p>
        </Section>
        <SourceGridInfo cloud={cloud} summary={data.summary} />
      </aside>
      <div className="order-1 flex min-h-0 min-w-0 flex-1 flex-col bg-[#0b1821] text-white md:order-2">
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <PointScene
            ref={scene}
            positions={geometry.positions}
            colors={geometry.colors}
            voxelSize={centres ? undefined : overlay ? size * overlayEdgeFactor : size}
            overlayPoints={overlay?.geometry}
            pointSize={dotSize}
            bounds={ranges.bounds}
            label={cloud.label + ' · full-survey occupied voxels'}
            camera={camera}
            onCameraChange={setCamera}
            selected={selected}
            onPick={pick}
            gesturePreview
            background="#0b1821"
          />
          <div className="absolute left-2 top-2 z-[1] flex items-center gap-1 rounded-lg border border-white/15 bg-[#102534]/95 p-1 shadow md:left-4 md:top-4">
            <StyledSelect
              className="h-8 w-[86px] rounded border-0 bg-[#102534] px-1 text-xs text-white"
              value={view}
              aria-label="Source voxel camera"
              onChange={(e) => setCamera(VIEWS[e.target.value as keyof typeof VIEWS])}
            >
              {view === 'Custom' && <option disabled>Custom</option>}
              {Object.keys(VIEWS).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </StyledSelect>
            <Button
              variant="ghost"
              size="icon-field"
              className="text-slate-100 hover:bg-white/10 hover:text-white"
              aria-label="Reset source voxel camera"
              onClick={() => setCamera(HOME)}
            >
              <RotateCcw />
            </Button>
          </div>
          {(overlay || centres) && (
            <div className="pointer-events-none absolute right-2 top-2 max-w-[48%] rounded-md border border-white/15 bg-[#102534]/95 px-2 py-1.5 text-[11px] tabular-nums shadow md:right-4 md:top-4">
              {overlay && <p className="font-medium text-white">{overlayLabel}</p>}
              <p className="text-slate-300">
                {centres ? 'Voxel centres' : num(overlayEdgeFactor * 100) + '% cube size'}
              </p>
            </div>
          )}
          {!visible && (
            <div
              role="status"
              className="absolute left-1/2 top-1/2 max-w-[90%] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-background p-3 text-center text-xs text-foreground shadow"
            >
              <p className="mb-2">No occupied voxels match.</p>
              <Button variant="outline" size="sm" onClick={() => update(unrestricted)}>
                Show all voxels
              </Button>
            </div>
          )}
          <div className="pointer-events-none absolute bottom-3 left-3 hidden w-52 rounded-md bg-[#0b1925]/90 px-3 py-2 text-xs shadow ring-1 ring-white/10 md:bottom-5 md:left-5 md:block">
            <p className="mb-1.5 font-medium">Points per {num(size, 2)} m voxel</p>
            <ScaleBar gradient={scale.gradient} domain={domain} />
            <p className="mt-1 text-[11px] text-slate-300">{scale.caption}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/10 px-3 py-2 text-[11px] text-slate-200">
          <p role="status" className="text-balance tabular-nums">
            <strong className="text-teal-200">Source #{productId(cloud)}</strong> · {updating ? 'Updating…' : scope}
          </p>
          <p className="hidden text-slate-300 lg:block">Drag to rotate · Scroll to zoom · Click a voxel to inspect</p>
        </div>
      </div>
    </div>
  )
}

export function SourceVoxels({ cloud, onSample, session }: Props) {
  if (!cloud.voxels)
    return (
      <div role="status" className="m-auto space-y-3 p-4 text-center text-sm">
        <p>This survey has no published voxel counts.</p>
        <Button onClick={onSample} size="sm" variant="outline">
          Open sample grid
        </Button>
      </div>
    )
  return <Product key={cloud.id} cloud={cloud} data={cloud.voxels} onSample={onSample} session={session} />
}
