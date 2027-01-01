import { useMemo, useRef, useState } from 'react'
import { Download, FileUp, Focus, Grid3X3, Info, RotateCcw, Scan } from 'lucide-react'
import { PointScene, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { useKeyedState } from '../../useKeyedState'
import { ACTION, SELECT } from '../DisplayControls'
import { HOME, VIEWS, num } from '../viewState'
import { exampleModel } from './example'
import { structureGeometry, type Selection } from './geometry'
import { Inspection } from './Inspection'
import {
  FORMAT,
  MAX_BYTES,
  matches,
  parseStructure,
  supports,
  type Mode,
  type Ranges,
  type Structure,
  type Tree,
} from './model'
import { TreeTable } from './TreeTable'
import './structure.css'

const start: SceneCamera = { ...HOME, azimuth: -15, elevation: 14 }
const buttons = 'size-8 shrink-0 touch:size-10'
const downloadExample = () =>
  downloadText(JSON.stringify(exampleModel()), 'synthetic-branch-models.json', 'application/json')

function FormatGuide({ close }: { close: () => void }) {
  return (
    <PanelDialog
      title="Branch models"
      subtitle="Local JSON · Metric coordinates"
      size="md"
      onOpenEffect={() => undefined}
      onClose={close}
      bodyClassName="space-y-4 text-sm leading-relaxed"
    >
      <p>
        A quantitative structure model (QSM) represents stems and branches as linked cylinders. This viewer reads models
        already fitted by other software. The teaching trees are synthetic. The Nazko capture had no fitted branch
        product.
      </p>
      <p>
        Select a local JSON file up to 8 MiB. Use east, north and up coordinates in metres in a single frame. This
        viewer keeps your file in memory while the panel is open.
      </p>
      <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">
        {JSON.stringify(
          {
            format: FORMAT,
            units: 'm',
            source: 'Synthetic stem',
            synthetic: true,
            trees: [{ id: 'T1', cylinders: [{ id: 1, parent: null, start: [0, 0, 0], end: [0, 0, 2], radius: 0.15 }] }],
          },
          null,
          2,
        )}
      </pre>
      <p>
        Each tree needs a unique ID and cylinders or a mesh. Each cylinder has a unique ID within its tree, a parent ID
        and a positive radius. Use one null parent for the root. An indexed <code>mesh</code> has <code>vertices</code>{' '}
        as XYZ triples and <code>faces</code> as triples of zero-based vertex indices.
      </p>
      <p>
        Height is the vertical span of axis endpoints, or mesh vertices for mesh-only trees. QSM volume sums πr² ×
        length for all cylinders, including any overlaps. In the optional <code>metrics</code> object, specify{' '}
        <code>dbhCm</code> in centimetres and <code>crownRadius</code> in metres. Missing values stay unavailable.
      </p>
      <Button variant="outline" onClick={downloadExample}>
        <Download />
        Download synthetic JSON
      </Button>
    </PanelDialog>
  )
}

function BranchScene({
  data,
  mode,
  changeMode,
  shown,
  selection,
  pick,
  isolated,
  isolate,
  clearRanges,
}: {
  data: Structure
  mode: Mode
  changeMode: (next: Mode) => void
  shown: Tree[]
  selection: Selection | null
  pick: (part: Selection | null) => void
  isolated: boolean
  isolate: (value: boolean) => void
  clearRanges: () => void
}) {
  // Keep camera gestures local so a drag never rebuilds the measurement table.
  const [camera, setCamera] = useKeyedState(shown, () => start)
  const [grid, setGrid] = useState(true)
  const geometry = useMemo(() => structureGeometry(shown, mode, grid, selection), [shown, mode, grid, selection])
  const cameraOptions = { Orbit: start, Top: VIEWS.Top, Front: VIEWS.Front, Side: VIEWS.Right }
  const activeCamera = Object.entries(cameraOptions).find(
    ([, c]) => camera.azimuth === c.azimuth && camera.elevation === c.elevation,
  )
  return (
    <div className="branch-scene flex h-[54%] min-h-[250px] min-w-0 shrink-0 flex-col md:h-auto md:min-h-0 md:flex-1">
      <div className="branch-toolbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b p-2 sm:gap-3 sm:px-3">
        <SegmentedControl<Mode>
          label="Branch geometry"
          className="max-[360px]:[&>button]:px-1 max-md:landscape:[&>button]:px-1"
          size="sm"
          value={mode}
          onChange={changeMode}
          fullWidth={false}
          options={[
            { value: 'cylinders', label: 'Cylinders', disabled: !data.trees.some((t) => supports(t, 'cylinders')) },
            { value: 'axes', label: 'Axes', disabled: !data.trees.some((t) => supports(t, 'cylinders')) },
            { value: 'mesh', label: 'Mesh', disabled: !data.trees.some((t) => supports(t, 'mesh')) },
          ]}
        />
        <div className="ml-auto flex items-center gap-1">
          <StyledSelect
            className={SELECT + ' w-[75px] px-1 touch:min-h-10'}
            aria-label="Branch camera"
            value={activeCamera?.[0] ?? 'custom'}
            onChange={(e) => setCamera(cameraOptions[e.target.value as keyof typeof cameraOptions])}
          >
            {!activeCamera && (
              <option value="custom" disabled>
                Custom
              </option>
            )}
            {Object.keys(cameraOptions).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </StyledSelect>
          <Button
            variant="ghost"
            size="icon"
            className={buttons}
            aria-label="Metric grid"
            title="Metric grid"
            aria-pressed={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid3X3 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={buttons}
            aria-label="Fit branch view"
            title="Fit branch view"
            onClick={() => setCamera(start)}
          >
            <Scan />
          </Button>
        </div>
      </div>
      <div className="branch-geometry relative min-h-0 flex-1 overflow-hidden bg-[#0b1821] text-white">
        {geometry ? (
          <PointScene
            positions={geometry.positions}
            colors={geometry.colors}
            lines={geometry.lines}
            triangles={geometry.triangles}
            bounds={geometry.bounds}
            selected={geometry.positions.length ? 0 : null}
            pointSize={3}
            background="#0b1821"
            camera={camera}
            onCameraChange={setCamera}
            label={(data.synthetic ? 'Synthetic' : 'Local') + ' branch models · ' + mode}
            onPick={(i) => {
              if (i === null) pick(null)
              else if (i > 0) pick(geometry.parts[i - 1])
            }}
          />
        ) : (
          <div role="status" className="flex h-full flex-col items-center justify-center gap-3 p-3 text-sm">
            <span>No trees match these ranges.</span>
            <Button variant="secondary" onClick={clearRanges}>
              Clear ranges
            </Button>
          </div>
        )}
        {geometry && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-[#102534]/90 px-2 py-1 text-[11px] tabular-nums text-slate-200 sm:left-4 sm:top-4">
            {num(geometry.parts.length)} {mode === 'axes' ? 'axes' : mode === 'mesh' ? 'triangles' : 'cylinders'}
            {grid && (
              <span className="max-md:landscape:block">
                <span className="max-md:landscape:hidden"> · </span>
                {num(geometry.step, 5)} m grid
              </span>
            )}
          </div>
        )}
        <p className="pointer-events-none absolute bottom-3 left-4 hidden rounded bg-[#0b1821]/90 px-2 py-1 text-[11px] text-slate-300 lg:block">
          Drag to orbit · Shift + drag to pan · Scroll to zoom · Pick to inspect
        </p>
      </div>
      <div className="branch-selection flex min-h-12 shrink-0 items-center justify-between gap-2 bg-[#102534] px-3 py-1.5 text-xs text-white">
        <span className="min-w-0 truncate" role="status">
          {selection ? (
            <>
              <span className="mr-2 inline-block size-2 rounded-full bg-amber-400" />
              Tree {selection.tree.id}
              {selection.index !== null && (
                <span className="text-rose-300 max-md:landscape:block max-md:landscape:truncate">
                  <span className="max-md:landscape:hidden"> · </span>
                  {mode === 'mesh'
                    ? 'Face ' + (selection.index + 1)
                    : 'Cylinder ' + selection.tree.cylinders[selection.index].id}
                </span>
              )}
            </>
          ) : (
            'Select a tree or branch'
          )}
        </span>
        <Button
          variant="secondary"
          size="field"
          touchSize="default"
          className={ACTION + ' shrink-0'}
          disabled={!selection}
          aria-pressed={isolated}
          onClick={() => {
            isolate(!isolated)
          }}
        >
          <Focus />
          {isolated ? 'Show context' : 'Isolate tree'}
        </Button>
      </div>
    </div>
  )
}

function ModelWorkspace({ data }: { data: Structure }) {
  const hasQsm = data.trees.some((t) => supports(t, 'cylinders'))
  const [mode, setMode] = useState<Mode>(hasQsm ? 'cylinders' : 'mesh')
  const [isolated, isolate] = useState(false)
  const [ranges, setRanges] = useState<Ranges>({})
  const [linked, setLinked] = useState(true)
  const product = mode === 'mesh' ? 'mesh' : 'cylinders'
  const available = useMemo(() => data.trees.filter((t) => supports(t, product)), [data, product])
  const [selection, setSelection] = useState<Selection | null>(() => ({
    tree: available.reduce((a, b) => (a.values.height! >= b.values.height! ? a : b)),
    index: null,
  }))
  const rows = useMemo(() => available.filter((t) => matches(t, ranges)), [available, ranges])
  const focused = isolated ? selection?.tree : null
  const shown = useMemo(() => (focused ? [focused] : linked ? rows : available), [focused, linked, rows, available])
  const pick = (next: Selection | null) => {
    if (!next) isolate(false)
    setSelection(next)
  }
  function changeMode(next: Mode) {
    if (next === mode) return
    if (selection) {
      if (!supports(selection.tree, next)) pick(null)
      else if (mode === 'mesh' || next === 'mesh') pick({ ...selection, index: null })
    }
    setMode(next)
  }
  function filter(next: Ranges, link: boolean) {
    if (selection && link && !matches(selection.tree, next)) pick(null)
    setRanges(next)
    setLinked(link)
  }
  return (
    <div className="branch-workspace flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
      <BranchScene
        data={data}
        mode={mode}
        changeMode={changeMode}
        shown={shown}
        selection={selection}
        pick={pick}
        isolated={isolated}
        isolate={isolate}
        clearRanges={() => filter({}, linked)}
      />
      <aside
        aria-label="Branch model controls"
        className="min-h-36 min-w-0 flex-1 overflow-y-auto border-l md:min-h-0 md:w-[355px] md:flex-none xl:w-[405px]"
      >
        {available.length !== data.trees.length && (
          <p className="border-b bg-muted px-3 py-2 text-xs">
            {available.length} of {data.trees.length} trees include {mode === 'mesh' ? 'meshes' : 'cylinders'}.
          </p>
        )}
        <TreeTable
          trees={available}
          rows={rows}
          selected={selection?.tree ?? null}
          ranges={ranges}
          linked={linked}
          onFilter={filter}
          onSelect={(tree) => pick({ tree, index: null })}
        />
        <Inspection mode={mode} selection={selection} pick={pick} />
        <p className="p-3 text-[11px] leading-relaxed text-muted-foreground">
          Height uses the vertical span of cylinder axes, or vertices for mesh-only trees. QSM volume sums the cylinders
          including overlaps. DBH and other model descriptors come from the file.
        </p>
      </aside>
    </div>
  )
}

export function StructureView() {
  const [model, setModel] = useState(() => ({ data: parseStructure(exampleModel()), version: 0, local: false }))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [guide, setGuide] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const { data, version, local } = model
  function open(input: Structure, local: boolean) {
    setModel((current) => ({ data: input, version: current.version + 1, local }))
    setError('')
  }
  async function load(f: File) {
    setError('')
    setLoading(true)
    try {
      if (f.size > MAX_BYTES) throw Error('Select a JSON file up to 8 MiB.')
      open(parseStructure(JSON.parse(await f.text())), true)
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? 'Invalid JSON. Check the file format.'
          : e instanceof Error
            ? e.message
            : 'Unable to read the file.',
      )
    } finally {
      setLoading(false)
    }
  }
  return (
    <section
      aria-label="Branch models"
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground accent-teal-600"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <Badge tone={data.synthetic ? 'warning' : 'info'} size="sm">
            {data.synthetic ? 'Synthetic example' : 'Local file'}
          </Badge>
          <div className="min-w-0">
            <p className="max-w-[45vw] truncate font-medium max-md:landscape:max-w-32" title={data.source}>
              {local ? data.source : 'Independent of the plot'}
            </p>
            {local && <p className="text-[11px] text-muted-foreground">Leaving closes this file.</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="outline"
            size="field"
            touchSize="default"
            className={ACTION}
            disabled={loading}
            onClick={() => file.current?.click()}
          >
            <FileUp />
            {loading ? 'Reading…' : 'Open JSON'}
          </Button>
          <input
            ref={file}
            hidden
            type="file"
            aria-label="Local tree model JSON"
            accept=".json,application/json"
            disabled={loading}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void load(f)
            }}
          />
          <Button variant="ghost" size="field" touchSize="default" className={ACTION} onClick={downloadExample}>
            <Download />
            Example
          </Button>
          {local && (
            <Button
              variant="ghost"
              size="icon"
              className={buttons}
              disabled={loading}
              title="Restore example"
              aria-label="Restore example"
              onClick={() => open(parseStructure(exampleModel()), false)}
            >
              <RotateCcw />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className={buttons}
            title="File format and metrics"
            aria-label="File format and metrics"
            onClick={() => setGuide(true)}
          >
            <Info />
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="break-words border-b bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error} The previous model is still shown.
        </p>
      )}
      <ModelWorkspace key={version} data={data} />
      {guide && <FormatGuide close={() => setGuide(false)} />}
    </section>
  )
}
