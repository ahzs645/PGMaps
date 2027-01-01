import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, Scan } from 'lucide-react'
import { NeuralTreeInspector } from './NeuralTreeInspector'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { Basemap } from '../basemaps'
import type { IsolatedPoint } from '../treeIsolation'
import { prepareTreeProfileRange } from '../treeProfiles'
import snapshotUrl from './neural.generated.json?url'
import { ComparisonMap, sameCamera, type ComparisonCamera } from './ComparisonMap'
import { ComparisonPane } from './ComparisonPane'
import { ComparisonProfile } from './ComparisonProfile'
import {
  checkNeuralSnapshot,
  neuralAssignments,
  neuralCoverage,
  neuralCrop,
  neuralLabelColour,
  neuralReturnGroups,
  semanticLabel,
  NEURAL_NAMES,
  SEMANTIC_NAMES,
  type NeuralColour,
  type NeuralModel,
  type NeuralSnapshot,
} from './neuralData'
import { DEFAULT_LOCALE } from '@/lib/format'

const percent = (n: number) => `${(n * 100).toFixed(1)}%`
export function NeuralComparison({ basemap, sourceSha }: { basemap: Basemap; sourceSha?: string }) {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState<NeuralSnapshot | null>(null),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    const abort = new AbortController()
    fetch(snapshotUrl, { signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error(`Neural snapshot unavailable (${r.status})`)
        return r.json()
      })
      .then((next) => {
        checkNeuralSnapshot(next, sourceSha)
        if (active) setData(next)
      })
      .catch((e) => {
        if (active) setError(String(e))
      })
    return () => {
      active = false
      abort.abort()
    }
  }, [sourceSha, attempt])
  if (!data || (sourceSha && data.source_sha256 !== sourceSha))
    return (
      <div className="space-y-3 p-6">
        {error ? (
          <InlineAlert tone="error" title="Could not load the neural results">
            {error}
          </InlineAlert>
        ) : (
          <InlineAlert loading>Loading verified preliminary neural results…</InlineAlert>
        )}
        {error && (
          <Button
            onClick={() => {
              setError('')
              setAttempt((n) => n + 1)
            }}
          >
            Retry
          </Button>
        )}
      </div>
    )
  return (
    <NeuralViews
      key={`${data.source_sha256}-${data.snapshot_utc}`}
      data={data}
      basemap={basemap}
      initialView={params.get('inspect') === 'trees' ? 'trees' : 'coverage'}
      onViewChange={(view) =>
        setParams(
          (previous) => {
            const next = new URLSearchParams(previous)
            if (view === 'trees') next.set('inspect', 'trees')
            else next.delete('inspect')
            return next
          },
          { replace: true },
        )
      }
    />
  )
}
export function NeuralViews({
  data,
  basemap,
  initialView = 'coverage',
  onViewChange,
}: {
  data: NeuralSnapshot
  basemap: Basemap
  initialView?: string
  onViewChange?: (view: string) => void
}) {
  const [view, setView] = useState(initialView),
    [sampleId, setSampleId] = useState(data.samples[0].id),
    [colour, setColour] = useState<NeuralColour>('instance'),
    [angle, setAngle] = useState(0),
    [difference, setDifference] = useState(false),
    [pickedRow, setPickedRow] = useState<number | null>(null),
    [isolation, setIsolation] = useState<NeuralModel | 'all'>('all'),
    [cell, setCell] = useState(''),
    [camera, setCamera] = useState<ComparisonCamera | null>(null),
    [reset, setReset] = useState(0)
  const mobile = useIsMobile()
  const sample = data.samples.find((s) => s.id === sampleId) ?? data.samples[0]
  const crop = useMemo(() => neuralCrop(data, sample), [data, sample])
  const groups = useMemo(() => neuralReturnGroups(sample, pickedRow), [sample, pickedRow])
  // Both panes always draw the same returns. Only their model labels differ.
  const { visible, radius } = useMemo(() => {
    if (!groups || isolation === 'all' || groups[isolation].id === null) return { visible: crop, radius: 38 }
    const points = crop.points.filter((point) => groups[isolation].rows.has(point.index))
    const midpoint = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2
    const centre: [number, number] = [midpoint(points.map((p) => p.lon)), midpoint(points.map((p) => p.lat))]
    const visible = { ...crop, centre, points }
    const profile = prepareTreeProfileRange(visible, { minHeight: -Infinity, maxHeight: Infinity })
    return { visible, radius: profile.radius + 1 }
  }, [crop, groups, isolation])
  const pickedIndex = visible.points.findIndex((point) => point.index === pickedRow)
  const picked = visible.points[pickedIndex] ?? null
  const pick = (point: IsolatedPoint | null) => {
    setPickedRow(point?.index ?? null)
    if (!point && isolation !== 'all') {
      setIsolation('all')
      setCamera(null)
    }
  }
  const assignments = useMemo(
    () => ({ sat: neuralAssignments(sample, 'sat', colour), forainet: neuralAssignments(sample, 'forainet', colour) }),
    [sample, colour],
  )
  const features = useMemo(
    () => ({ sat: neuralCoverage(data, 'sat', difference), forainet: neuralCoverage(data, 'forainet', difference) }),
    [data, difference],
  )
  const centre: [number, number] = [(data.bounds[0] + data.bounds[2]) / 2, (data.bounds[1] + data.bounds[3]) / 2]
  const height = Math.max(5, Math.ceil(Math.max(...visible.points.map((p) => p.height)) / 5) * 5)
  const minHeight = Math.min(0, Math.floor(Math.min(...visible.points.map((p) => p.height))))
  const selectedCell = data.cells.features.find((f) => f.properties.id === cell)?.properties
  const onCamera = (c: ComparisonCamera) => setCamera((old) => (sameCamera(old, c) ? old : c))
  const changeView = (v: string) => {
    setView(v)
    onViewChange?.(v)
    setCamera(null)
    if (v === 'coverage' || v === 'trees') pick(null)
  }
  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden"
      aria-label="Preliminary neural comparison"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && picked) pick(null)
      }}
    >
      <CollapsibleSection
        label="Preliminary"
        summary={`${percent(data.common_returns / data.total_returns)} of tile · ${data.common_returns.toLocaleString(DEFAULT_LOCALE)} matched returns`}
        className="shrink-0 bg-warning/10"
        contentClassName="px-3 pb-2 text-xs leading-5"
      >
        Both models processed {data.common_chunks} of {data.total_chunks} chunks in this snapshot from{' '}
        {new Date(data.snapshot_utc).toLocaleString(DEFAULT_LOCALE)}. Tree IDs are local to each chunk. Full-tile counts
        require merging across boundaries.
      </CollapsibleSection>
      <div className="flex max-h-[25dvh] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-b p-2 text-xs">
        <SegmentedControl
          label="Neural comparison view"
          className="max-w-full overflow-x-auto max-sm:w-full max-sm:[&>button]:whitespace-normal max-sm:[&>button]:px-1"
          size="sm"
          fullWidth={false}
          value={view}
          onChange={changeView}
          options={[
            { value: 'trees', label: 'Individual trees' },
            { value: 'coverage', label: 'Coverage maps' },
            { value: '3d', label: '3D samples' },
            { value: 'profile', label: 'Side profiles' },
          ]}
        />
        {view === 'coverage' ? (
          <CheckboxField
            label="Show assigned / unassigned disagreement"
            checked={difference}
            onCheckedChange={setDifference}
          />
        ) : (
          view !== 'trees' && (
            <>
              <label>
                <span className="max-sm:sr-only">Matched chunk </span>
                <StyledSelect
                  aria-label="Neural point sample"
                  className="rounded border bg-background p-1.5 max-sm:w-20"
                  value={sample.id}
                  onChange={(e) => {
                    setSampleId(e.target.value)
                    setCamera(null)
                    pick(null)
                  }}
                >
                  {data.samples.map((s) => (
                    <option key={s.id} value={s.id}>
                      {mobile ? s.id : `${s.id} · ${s.original_returns.toLocaleString(DEFAULT_LOCALE)} returns`}
                    </option>
                  ))}
                </StyledSelect>
              </label>
              <SegmentedControl
                label="Neural point colours"
                size="sm"
                fullWidth={false}
                value={colour}
                onChange={(v) => setColour(v as NeuralColour)}
                options={[
                  { value: 'instance', label: 'Tree candidates' },
                  { value: 'semantic', label: 'Point classes' },
                ]}
              />
            </>
          )
        )}
        {view === 'profile' && (
          <NumericRangeField
            label="Rotation"
            aria-label="Neural profile rotation"
            layout="inline"
            valueSeparator=" "
            display={`${angle}°`}
            className="w-32 space-y-1"
            min={0}
            max={180}
            step={5}
            value={angle}
            onChange={setAngle}
          />
        )}
        {view !== 'trees' && (
          <Button
            size={mobile ? 'icon-sm' : 'sm'}
            variant="outline"
            aria-label="Fit views"
            onClick={() => {
              setReset((n) => n + 1)
              setCamera(null)
              if (view === 'profile') setAngle(0)
            }}
          >
            {mobile ? <Scan aria-hidden /> : 'Fit views'}
          </Button>
        )}
        <a
          className="ml-auto p-1 underline"
          href={snapshotUrl}
          download="preliminary-neural-results.json"
          aria-label="Download snapshot"
        >
          <Download className="size-4 sm:hidden" aria-hidden />
          <span className="hidden sm:inline">Download snapshot</span>
        </a>
      </div>
      {view === 'trees' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <NeuralTreeInspector snapshot={data} basemap={basemap} />
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            <div className="flex h-full min-h-[560px] flex-col gap-2 lg:min-h-[340px] lg:flex-row">
              {(['sat', 'forainet'] as NeuralModel[]).map((model) => (
                <ComparisonPane
                  key={model}
                  label={model === 'sat' ? 'A' : 'B'}
                  title={NEURAL_NAMES[model]}
                  metrics={
                    groups
                      ? [
                          {
                            label: 'Picked candidate',
                            value:
                              groups[model].id === null
                                ? 'Unassigned'
                                : `#${groups[model].id} · ${groups[model].rows.size.toLocaleString(DEFAULT_LOCALE)} sampled`,
                          },
                          { label: 'Predicted class', value: groups[model].pointClass },
                        ]
                      : [
                          {
                            label: 'Returns assigned to candidates',
                            value: percent(data.models[model].assigned / data.common_returns),
                          },
                          {
                            label: 'Tree-class returns',
                            value: percent(data.models[model].tree_class / data.common_returns),
                          },
                        ]
                  }
                >
                  {view === 'profile' ? (
                    <ComparisonProfile
                      crop={visible}
                      minHeight={minHeight}
                      assignments={assignments[model]}
                      angle={angle}
                      height={height}
                      radius={radius}
                      picked={picked}
                      onPick={pick}
                    />
                  ) : (
                    <ComparisonMap
                      label={`${NEURAL_NAMES[model]} preliminary map`}
                      centre={view === 'coverage' ? centre : crop.centre}
                      bounds={view === 'coverage' ? data.bounds : undefined}
                      focusKey={`neural-${view}-${sample.id}-${isolation}-${reset}`}
                      zoom={view === 'coverage' ? 16 : 19}
                      view={view === 'coverage' ? 'top' : '3d'}
                      basemap={basemap}
                      features={view === 'coverage' ? features[model] : undefined}
                      references={view === 'coverage' ? data.outline : undefined}
                      crop={view === 'coverage' ? null : visible}
                      picked={picked}
                      onPointPick={view === '3d' ? pick : undefined}
                      assignments={assignments[model]}
                      camera={camera}
                      onCamera={onCamera}
                      onFeaturePick={setCell}
                      overlayOpacity={0.8}
                    />
                  )}
                </ComparisonPane>
              ))}
            </div>
          </div>
          <div className="max-h-[20dvh] shrink-0 overflow-y-auto border-t px-3 py-2 text-xs leading-5 md:max-h-[24dvh]">
            {view === 'coverage' ? (
              <>
                <p>
                  <strong>
                    {difference ? 'Assigned / unassigned disagreement' : 'Assigned return share'}: 0–100%.
                  </strong>{' '}
                  {difference
                    ? 'Pale yellow → red means more original returns assigned by only one model.'
                    : 'Pale → dark green means a larger share of original returns belongs to accepted candidates.'}{' '}
                  Empty parts of the outlined tile are pending, not zero. Cameras are linked.
                </p>
                <p>
                  Models differ on assignment for{' '}
                  <strong>{percent(data.assignment_disagreement_returns / data.common_returns)}</strong> of matched
                  returns. These shares measure points, not canopy area or accuracy.
                </p>
                {selectedCell && (
                  <p>
                    Chunk {selectedCell.id}: {selectedCell.returns.toLocaleString(DEFAULT_LOCALE)} returns ·
                    SegmentAnyTree {percent(selectedCell.sat_share)} assigned · ForAINet{' '}
                    {percent(selectedCell.forainet_share)} assigned · disagreement {percent(selectedCell.disagreement)}.
                  </p>
                )}
              </>
            ) : (
              <>
                <div
                  className="mb-1 flex flex-wrap items-center gap-2"
                  role="group"
                  aria-label="Compare sampled return"
                >
                  {groups && picked ? (
                    <>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon-sm"
                          touchSize="default"
                          variant="outline"
                          aria-label="Previous sampled return"
                          disabled={pickedIndex <= 0}
                          onClick={() => pick(visible.points[pickedIndex - 1])}
                        >
                          <ChevronLeft />
                        </Button>
                        <strong role="status" className="tabular-nums">
                          Row {picked.index} · {picked.height.toFixed(2)} m above terrain
                        </strong>
                        <Button
                          size="icon-sm"
                          touchSize="default"
                          variant="outline"
                          aria-label="Next sampled return"
                          disabled={pickedIndex >= visible.points.length - 1}
                          onClick={() => pick(visible.points[pickedIndex + 1])}
                        >
                          <ChevronRight />
                        </Button>
                      </div>
                      <SegmentedControl
                        label="Isolate a candidate in both panes"
                        size="sm"
                        fullWidth={false}
                        value={isolation}
                        onChange={(model) => {
                          setIsolation(model)
                          setCamera(null)
                        }}
                        options={[
                          { value: 'all', label: 'Show all' },
                          { value: 'sat', label: 'Isolate A', disabled: groups.sat.id === null },
                          { value: 'forainet', label: 'Isolate B', disabled: groups.forainet.id === null },
                        ]}
                      />
                      <Button size="sm" variant="ghost" onClick={() => pick(null)}>
                        Clear selection
                      </Button>
                      <span>
                        {groups.sat.id !== null && groups.forainet.id !== null
                          ? `${groups.shared.toLocaleString(DEFAULT_LOCALE)} sampled returns in both candidates.`
                          : 'Unassigned returns have no candidate to isolate.'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const index = sample.models.sat.instance.findIndex(
                            (id, i) => id >= 0 && sample.models.forainet.instance[i] >= 0,
                          )
                          pick(crop.points[Math.max(index, 0)])
                        }}
                      >
                        Inspect a return
                      </Button>
                      Pick a point in either pane to compare its predicted groups and classes.
                    </>
                  )}
                </div>
                <p>
                  Both panes show {visible.points.length.toLocaleString(DEFAULT_LOCALE)} of{' '}
                  {sample.points.length.toLocaleString(DEFAULT_LOCALE)} sampled returns in chunk {sample.id} (
                  {sample.original_returns.toLocaleString(DEFAULT_LOCALE)} original returns). Isolation uses only the
                  sample. The models labelled a 0.2 m voxel grid, then transferred the labels to the original returns.{' '}
                  {colour === 'instance'
                    ? 'Grey means unassigned. Candidate IDs and colours are local to each model.'
                    : 'The colours show model predictions. Original LAS classes remain unchanged.'}
                </p>
                {colour === 'semantic' && (
                  <div className="flex flex-wrap gap-x-4">
                    {(['sat', 'forainet'] as NeuralModel[]).map((model) => (
                      <div key={model}>
                        <strong>{NEURAL_NAMES[model]}:</strong>{' '}
                        {SEMANTIC_NAMES[model].map((name, cls) => (
                          <span className="mr-2 inline-flex items-center gap-1" key={name}>
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ background: neuralLabelColour(semanticLabel(model, cls)) }}
                            />
                            {name}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
