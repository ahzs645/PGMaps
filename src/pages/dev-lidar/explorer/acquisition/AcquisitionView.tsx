import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Boxes, ChevronLeft, ChevronRight, Download, Orbit, RotateCcw, Route, Upload, X } from 'lucide-react'
import { PointScene, type SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { StyledSelect, NumberField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { useIsMobile } from '@/hooks/useIsMobile'
import { ACTION } from '../DisplayControls'
import { HOME, VIEWS, num } from '../viewState'
import { cellCenter, MAX_FILE_BYTES, parseAcquisition, type Acquisition } from './acquisition'
import { acquisitionExample } from './example'
import {
  CLASS_LEGEND,
  FRACTION_SCALE,
  acquisitionScene,
  initialOptions,
  type AcquisitionScene,
  type SceneOptions,
} from './scene'
import { AcquisitionPanel } from './AcquisitionPanel'

function Inspection({
  data,
  scene,
  index,
  pick,
}: {
  data: Acquisition
  scene: AcquisitionScene
  index: number
  pick: (n: number | null) => void
}) {
  const cell = scene.cells[index]
  const sample = cell ? undefined : scene.samples[index]
  const track = scene.trackAt(index)
  const station = cell || sample ? undefined : scene.stations[index - scene.samples.length]
  const position = cell ? cellCenter(data.occlusion!, cell.index) : (sample ?? station!.xyz)
  const stamp = sample?.[3] ?? station?.time
  return (
    <section
      aria-label="Acquisition inspection"
      className="space-y-2 border-b bg-background/95 p-3 text-xs md:absolute md:bottom-4 md:right-4 md:z-10 md:max-h-[75%] md:w-[296px] md:overflow-auto md:overscroll-contain md:rounded-lg md:border md:shadow-xl"
    >
      <div className="flex items-center gap-1.5">
        {cell && (
          <span className="size-3 shrink-0 rounded-sm" style={{ background: CLASS_LEGEND[cell.state].colour }} />
        )}
        <h3 className="mr-auto min-w-0 break-words font-semibold">
          {cell ? CLASS_LEGEND[cell.state].label + ' voxel' : (station?.id ?? track?.path.id)}
        </h3>
        <Button aria-label="Close acquisition inspection" size="icon-xs" variant="ghost" onClick={() => pick(null)}>
          <X />
        </Button>
      </div>
      <KeyValueRows
        rows={[
          cell && { label: 'Cell index', value: cell.index.join(' · ') },
          {
            label: cell ? 'Centre XYZ (m)' : 'XYZ (m)',
            value: position
              .slice(0, 3)
              .map((n) => num(n, 4))
              .join(' · '),
          },
          cell && { label: 'Hit pulses', value: num(cell.hits) },
          cell && { label: 'Passed through', value: num(cell.misses) },
          cell && { label: 'Behind a return', value: num(cell.blocked) },
          cell && { label: 'Blocked fraction', value: cell.fraction === null ? 'Unavailable' : num(cell.fraction, 4) },
          track && {
            label: 'Path position',
            value: num(index - track.offset + 1) + ' of ' + num(track.path.samples.length),
          },
          !cell && { label: 'Quality', value: station?.quality ?? track?.path.quality },
          !cell && { label: 'Time', value: stamp === undefined ? 'Unavailable' : num(stamp, 3) + ' s' },
        ]}
      />
      {station?.note && <p className="break-words text-[11px] text-muted-foreground">{station.note}</p>}
      <div className="flex items-center justify-between gap-2 border-t pt-2">
        <Button
          size="icon-field"
          variant="outline"
          aria-label="Previous visible item"
          disabled={index === 0}
          onClick={() => pick(index - 1)}
        >
          <ChevronLeft />
        </Button>
        <NumberField
          label="Visible item"
          hideLabel
          className="w-[82px]"
          value={index + 1}
          min={1}
          max={scene.count}
          step={1}
          precision={0}
          updateOn="commit"
          inputClassName="h-8 text-center md:text-xs"
          onValueChange={(v) => pick(Math.round(v) - 1)}
        />
        <span className="text-muted-foreground">of {num(scene.count)}</span>
        <Button
          size="icon-field"
          variant="outline"
          aria-label="Next visible item"
          disabled={index === scene.count - 1}
          onClick={() => pick(index + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </section>
  )
}

function Survey({ data }: { data: Acquisition }) {
  const [options, setOptions] = useState(() => initialOptions(data))
  const [selected, setSelected] = useState<number | null>(null)
  // The playback target can change without rebuilding the visible paths or their buffers.
  const [activeIndex, setActiveIndex] = useState(0)
  const [camera, setCamera] = useState<SceneCamera>(HOME)
  const [playing, setPlaying] = useState(false)
  const mobile = useIsMobile()
  const sidebar = useRef<HTMLElement>(null)
  const inspectInSidebar = mobile && selected !== null
  useEffect(() => {
    const el = sidebar.current
    if (!inspectInSidebar || !el) return
    const scroll = el.scrollTop
    el.scrollTop = 0
    return () => {
      el.scrollTop = scroll
    }
  }, [inspectInSidebar])
  const scene = useMemo(() => acquisitionScene(data, options), [data, options])
  const patch = (changes: Partial<SceneOptions>) => {
    if (changes.pathIndex !== undefined) setActiveIndex(changes.pathIndex)
    if (
      changes.mode ||
      (changes.pathIndex !== undefined && !scene.tracks.some((t) => t.index === changes.pathIndex)) ||
      (changes.extraPaths !== undefined && changes.extraPaths.length !== options.extraPaths.length)
    )
      setCamera(HOME)
    if (
      changes.mode ||
      changes.pathIndex !== undefined ||
      changes.extraPaths !== undefined ||
      changes.showPath !== undefined ||
      changes.showStations !== undefined ||
      changes.hidden ||
      changes.range !== undefined
    ) {
      setSelected(null)
      setPlaying(false)
    }
    setOptions((current) => ({ ...current, ...changes }))
  }
  const inspect = (index: number | null) => {
    const track = index === null ? undefined : scene.trackAt(index)
    if (track) setActiveIndex(track.index)
    setPlaying(false)
    setSelected(index)
  }
  const reveal = (index: number | null) => {
    // A second pick can come from a station selector far below the existing inspector.
    if (inspectInSidebar && index !== null && sidebar.current) sidebar.current.scrollTop = 0
    inspect(index)
  }
  const scan = options.mode === 'scans'
  const hasScans = !!(data.paths.length || data.stations.length)
  const inspection = selected !== null && <Inspection data={data} scene={scene} index={selected} pick={inspect} />
  const view =
    Object.entries(VIEWS).find(([, v]) => v.azimuth === camera.azimuth && v.elevation === camera.elevation)?.[0] ??
    'Custom'
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row min-[540px]:landscape:flex-row">
      <aside
        ref={sidebar}
        aria-label="Acquisition controls"
        className="order-2 h-[42%] shrink-0 overflow-y-auto overscroll-contain border-t bg-background md:order-1 md:h-auto md:w-[294px] md:border-r md:border-t xl:w-[314px] min-[540px]:max-md:landscape:h-auto min-[540px]:max-md:landscape:w-[240px]"
      >
        {mobile && inspection}
        <AcquisitionPanel
          data={data}
          scene={scene}
          options={options}
          patch={patch}
          activeIndex={activeIndex}
          selected={selected}
          onPick={setSelected}
          onInspect={reveal}
          playing={playing}
          setPlaying={setPlaying}
        />
      </aside>
      <div className="order-1 flex min-h-0 min-w-0 flex-1 flex-col md:order-2">
        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#0b1821]">
          <PointScene
            {...scene.geometry}
            camera={camera}
            onCameraChange={setCamera}
            onPick={reveal}
            selected={selected}
            label={
              (data.source === 'synthetic' ? 'Synthetic example' : 'Local survey') +
              ' · ' +
              (scan ? 'scanner positions' : 'occlusion voxels')
            }
            background="#0b1821"
            gesturePreview
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-2 sm:p-4">
            {hasScans && data.occlusion ? (
              <SegmentedControl
                label="Acquisition view"
                size="sm"
                variant="solid"
                fullWidth={false}
                value={options.mode}
                onChange={(mode) => patch({ mode })}
                className="pointer-events-auto border border-white/15 bg-[#102534] p-1 text-white [&_button]:h-8 [&_button]:text-slate-100 [&_button:hover]:text-white max-[390px]:[&_svg]:hidden max-md:landscape:[&_svg]:hidden"
                options={[
                  {
                    value: 'occlusion',
                    label: 'Occlusion',
                    icon: Boxes,
                    activeClassName: 'bg-teal-700 dark:bg-teal-700',
                  },
                  { value: 'scans', label: 'Scanners', icon: Route, activeClassName: 'bg-teal-700 dark:bg-teal-700' },
                ]}
              />
            ) : (
              <span className="text-xs font-medium text-slate-100">
                {scan ? 'Scanner positions' : 'Occlusion voxels'}
              </span>
            )}
            <div className="pointer-events-auto flex items-center rounded-lg border border-white/15 bg-[#102534] p-1 text-white">
              <Orbit className="ml-1 hidden size-4 text-teal-300 sm:block max-md:landscape:hidden" />
              <StyledSelect
                className="h-8 max-w-24 bg-transparent px-1.5 text-xs text-white [&_option]:bg-[#102534]"
                aria-label="Acquisition camera"
                value={view}
                onChange={(e) => setCamera(VIEWS[e.target.value as keyof typeof VIEWS])}
              >
                {view === 'Custom' && <option disabled>Custom</option>}
                {Object.keys(VIEWS).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </StyledSelect>
              <Button
                size="icon-field"
                variant="ghost"
                aria-label="Reset acquisition camera"
                title="Reset camera"
                className="hover:bg-white/10 hover:text-white"
                onClick={() => setCamera(HOME)}
              >
                <RotateCcw />
              </Button>
            </div>
          </div>
          {!scene.count && (
            <div className="absolute left-1/2 top-1/2 w-fit max-w-[90%] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-background p-3 text-center text-xs shadow-xl">
              <p className="mb-2">{scan ? 'Scanner positions are hidden.' : 'No voxels match these filters.'}</p>
              <Button
                size="sm"
                onClick={() =>
                  patch(
                    scan
                      ? {
                          showPath: true,
                          showStations: true,
                          extraPaths: data.paths.map((_, i) => i).filter((i) => i !== options.pathIndex),
                        }
                      : { hidden: [], range: null },
                  )
                }
              >
                Show all
              </Button>
            </div>
          )}
          {!mobile && inspection}
          {selected === null && scene.count > 0 && (
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 max-w-[95%] rounded-md bg-[#0b1925]/90 px-3 py-2 text-[11px] text-slate-100 shadow-sm ring-1 ring-white/10 sm:bottom-4 sm:left-4">
              {!scan && options.colour === 'state' ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {Object.entries(CLASS_LEGEND).map(
                    ([key, item]) =>
                      !options.hidden.includes(key as keyof typeof CLASS_LEGEND) &&
                      scene.totals[key as keyof typeof CLASS_LEGEND] > 0 && (
                        <span key={key} className="inline-flex items-center gap-1">
                          <span className="size-2 rounded-sm" style={{ background: item.colour }} />
                          {item.label}
                        </span>
                      ),
                  )}
                </div>
              ) : !scan ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span>0%</span>
                    <span className="h-2 flex-1 rounded-sm" style={{ background: FRACTION_SCALE.gradient }} />
                    <span>100%</span>
                  </div>
                  <p>Blocked fraction · Grey means unavailable</p>
                </div>
              ) : scene.samples.length && scene.stations.length ? (
                'Pick a sample or gold station to inspect'
              ) : scene.samples.length ? (
                'Pick a trajectory sample to inspect'
              ) : (
                'Pick a gold station to inspect'
              )}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-[#0d1d29] px-3 py-1 text-[11px] text-slate-300">
          <span className="truncate tabular-nums">
            {scan
              ? num(scene.samples.length) +
                ' samples · ' +
                num(scene.stations.length) +
                (scene.stations.length === 1 ? ' station' : ' stations')
              : num(scene.cells.length) +
                ' of ' +
                num(data.occlusion!.cells.length) +
                (data.occlusion!.cells.length === 1 ? ' voxel' : ' voxels')}
          </span>
          <span className="hidden lg:inline">Drag to orbit · Shift + drag to pan · Click to inspect</span>
          <Button
            size="xs"
            className="shrink-0 px-2 text-[11px] text-teal-200 hover:bg-white/10 hover:text-white"
            variant="ghost"
            disabled={!scene.count}
            onClick={() => reveal(0)}
          >
            Inspect first
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The selected LiDAR plot is intentionally independent of this locally registered collection. */
export function AcquisitionView() {
  const [session, setSession] = useState(() => ({ data: acquisitionExample(), id: 0 }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0)
  const reset = () => {
    ++latest.current
    setSession({ data: acquisitionExample(), id: 0 })
    setError('')
    setBusy(false)
  }
  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    const id = ++latest.current
    setBusy(true)
    setError('')
    try {
      if (file.size > MAX_FILE_BYTES) throw Error('Choose a JSON file up to 32 MiB.')
      const text = await file.text()
      if (id !== latest.current) return
      const data = parseAcquisition(JSON.parse(text))
      setSession({ data, id })
    } catch (e) {
      if (id === latest.current)
        setError(
          e instanceof SyntaxError
            ? 'The selected file contains invalid JSON.'
            : e instanceof Error
              ? e.message
              : 'Could not read the selected file.',
        )
    } finally {
      if (id === latest.current) setBusy(false)
    }
  }
  const synthetic = session.data.source === 'synthetic'
  return (
    <section
      aria-label="Scanner acquisition and occlusion"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5 text-xs sm:gap-2 sm:px-3">
        <Badge tone={synthetic ? 'warning' : 'info'} variant="solid">
          {synthetic ? 'Synthetic example' : 'Local survey'}
        </Badge>
        <p className="hidden min-w-0 flex-1 truncate text-muted-foreground md:block">
          {synthetic
            ? 'Illustrative data only. No trajectory or visibility product is supplied with the explorer plots.'
            : session.data.title + ' · ' + session.data.frame}
        </p>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          aria-label="Acquisition JSON file"
          className="hidden"
          onChange={load}
        />
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION + ' ml-auto'}
          onClick={() => input.current?.click()}
          aria-label="Import acquisition JSON"
        >
          <Upload className="max-[430px]:hidden" />
          {busy ? 'Reading…' : 'Import JSON'}
        </Button>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          aria-label="Download synthetic example JSON"
          title="Download synthetic example JSON"
          onClick={() =>
            downloadText(
              JSON.stringify(acquisitionExample(), null, 2),
              'synthetic-acquisition.json',
              'application/json',
            )
          }
        >
          <Download />
          <span className="hidden sm:inline">Example JSON</span>
        </Button>
        {session.id !== 0 && (
          <Button
            size="field"
            variant="ghost"
            touchSize="default"
            className={ACTION}
            onClick={reset}
            aria-label="Return to synthetic example"
          >
            <RotateCcw />
            <span className="hidden sm:inline">Reset</span>
          </Button>
        )}
      </div>
      {error && (
        <InlineAlert className="m-1 flex shrink-0 items-center justify-between gap-2" tone="error">
          <span>{error} The current view was kept.</span>
          <Button size="sm" variant="ghost" onClick={() => setError('')}>
            Dismiss
          </Button>
        </InlineAlert>
      )}
      <Survey key={session.id} data={session.data} />
    </section>
  )
}
