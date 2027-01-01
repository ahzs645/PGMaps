import { useMemo } from 'react'
import { PlaybackControls } from '@pgmaps/geo-toolkit/ui'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { KeyValueRows } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ACTION, Interval, ScaleBar, Section, SELECT } from '../DisplayControls'
import { RAMPS, type Ramp } from '../attributes'
import { num } from '../viewState'
import { STATES, type Acquisition } from './acquisition'
import {
  CLASS_LEGEND,
  FRACTION_SCALE,
  pathLength,
  STATION_COLOUR,
  type AcquisitionScene,
  type SceneOptions,
  type Track,
} from './scene'

interface PanelProps {
  data: Acquisition
  scene: AcquisitionScene
  options: SceneOptions
  activeIndex: number
  patch: (changes: Partial<SceneOptions>) => void
  selected: number | null
  onPick: (index: number | null) => void
  onInspect: (index: number | null) => void
  playing: boolean
  setPlaying: (next: boolean) => void
}

function TrajectoryPicker({
  data,
  scene,
  options,
  active,
  patch,
}: Pick<PanelProps, 'data' | 'scene' | 'options' | 'patch'> & { active: Track }) {
  const visible = options.showPath ? scene.tracks.map((t) => t.index) : []
  function show(indices: number[], preferred = active.index) {
    const pathIndex = indices.includes(preferred) ? preferred : (indices[0] ?? preferred)
    patch({ pathIndex, extraPaths: indices.filter((i) => i !== pathIndex), showPath: indices.length > 0 })
  }
  return (
    <>
      <StyledSelect
        className={SELECT + ' w-full'}
        aria-label="Active trajectory"
        value={active.index}
        onChange={(event) => {
          const index = +event.target.value
          show(visible.length > 1 ? [...visible, index] : [index], index)
        }}
      >
        {data.paths.map((route, i) => (
          <option key={route.id} value={i}>
            {route.id} · {route.quality}
          </option>
        ))}
      </StyledSelect>
      <details className="text-xs">
        <summary className="cursor-pointer py-1 font-medium text-teal-700 dark:text-teal-300">
          Visible paths · {visible.length} of {data.paths.length}
        </summary>
        <div className="my-1 flex flex-wrap gap-1.5">
          <Button
            size="field"
            touchSize="default"
            className={ACTION}
            variant="outline"
            onClick={() => show(data.paths.map((_, i) => i))}
          >
            All paths
          </Button>
          <Button
            size="field"
            touchSize="default"
            className={ACTION}
            variant="outline"
            onClick={() => show([active.index])}
          >
            Active only
          </Button>
        </div>
        <div role="group" aria-label="Visible scanner paths" className="max-h-48 space-y-1 overflow-y-auto">
          {data.paths.map((route, index) => {
            const shown = visible.includes(index)
            return (
              <ToggleRow
                key={route.id}
                active={shown}
                label={route.id}
                description={route.quality + ' · ' + num(route.samples.length) + ' positions'}
                aria-label={'Show trajectory ' + route.id}
                title={route.id}
                tone="teal"
                onClick={() => show(shown ? visible.filter((i) => i !== index) : [...visible, index])}
              />
            )
          })}
        </div>
      </details>
    </>
  )
}

export function AcquisitionPanel({
  data,
  scene,
  options,
  activeIndex,
  patch,
  selected,
  onPick,
  onInspect,
  playing,
  setPlaying,
}: PanelProps) {
  const { stations, samples, domain, timeline, totals } = scene
  const scan = options.mode === 'scans'
  const picked = selected === null ? undefined : scene.trackAt(selected)
  const active = scene.tracks.find((t) => t.index === activeIndex)
  const path = active?.path
  const frame = selected !== null && picked ? selected - picked.offset : 0
  const distance = useMemo(() => (path ? pathLength(path.samples) : 0), [path])
  const stationIndex = selected === null || selected < samples.length ? -1 : selected - samples.length
  return (
    <>
      {data.occlusion && !scan && (
        <Section
          title="Occlusion cells"
          action={<span className="text-muted-foreground">{data.occlusion.size} m cubes</span>}
        >
          <SegmentedControl
            label="Voxel colour"
            size="sm"
            options={[
              { value: 'state', label: 'Class' },
              { value: 'fraction', label: 'Blocked fraction' },
            ]}
            value={options.colour}
            onChange={(colour) => patch({ colour })}
          />
          {options.colour === 'fraction' && (
            <div className="space-y-1">
              <ScaleBar
                gradient={FRACTION_SCALE.gradient}
                domain={[0, 1]}
                format={(v) => num(v * 100, 2) + '%'}
                picked={selected === null ? null : scene.cells[selected]?.fraction}
              />
              <p className="text-[11px] text-muted-foreground">Grey cells have no reported fraction.</p>
            </div>
          )}
          <div role="group" aria-label="Visible occlusion classes" className="space-y-1.5">
            {STATES.map((state) => {
              const item = CLASS_LEGEND[state]
              const hidden = options.hidden.includes(state)
              return (
                <ToggleRow
                  key={state}
                  active={!hidden}
                  tone="teal"
                  aria-label={'Show ' + item.label.toLowerCase() + ' cells'}
                  label={item.label}
                  description={item.detail}
                  disabled={!totals[state]}
                  className="px-2.5 py-1.5"
                  leading={
                    options.colour === 'state' && (
                      <span className="size-3 rounded-sm ring-1 ring-black/10" style={{ background: item.colour }} />
                    )
                  }
                  trailing={<span className="tabular-nums">{num(totals[state])}</span>}
                  onClick={() =>
                    patch({ hidden: hidden ? options.hidden.filter((s) => s !== state) : [...options.hidden, state] })
                  }
                />
              )
            })}
          </div>
          <Interval
            label="Blocked fraction"
            domain={[0, 1]}
            step={0.01}
            value={options.range}
            onChange={(range) => patch({ range })}
          />
          <p className="text-[11px] leading-4 text-muted-foreground">
            Class totals cover the file. Narrowing the range hides cells without a reported blocked fraction.
          </p>
        </Section>
      )}
      {active && path && timeline && domain && (
        <Section title={data.paths.length > 1 ? 'Scanner paths' : 'Scanner path'}>
          {data.paths.length > 1 && (
            <TrajectoryPicker data={data} scene={scene} options={options} active={active} patch={patch} />
          )}
          <ToggleRow
            active={options.showPath}
            tone="teal"
            label={scene.tracks.length > 1 ? 'Scanner paths' : path.id}
            aria-label="Show scanner path"
            description={
              scene.tracks.length > 1
                ? scene.tracks.length + ' trajectories'
                : path.quality === 'estimated'
                  ? 'Estimated trajectory'
                  : 'Measured trajectory'
            }
            leading={<span className="h-1.5 w-5 rounded-sm" style={{ background: timeline.gradient }} />}
            onClick={() => patch({ showPath: !options.showPath })}
          />
          {options.showPath && (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">Early to late</span>
                  <StyledSelect
                    className={SELECT}
                    aria-label="Trajectory colours"
                    value={options.palette}
                    onChange={(e) => patch({ palette: e.target.value as Ramp })}
                  >
                    {Object.keys(RAMPS).map((key) => (
                      <option key={key}>{key}</option>
                    ))}
                  </StyledSelect>
                </div>
                <ScaleBar
                  domain={domain}
                  gradient={timeline.gradient}
                  format={(v) => num(v, 3) + ' s'}
                  picked={picked?.path.samples[frame][3]}
                />
                {scene.tracks.length > 1 && (
                  <p className="break-words text-[11px] text-muted-foreground">
                    Shared file times · {data.timeBase ?? 'Elapsed seconds'}. Check that the paths use the same clock.
                  </p>
                )}
              </div>
              {scan && (
                <div className="space-y-1.5 rounded-md border p-2">
                  <PlaybackControls
                    label="Trajectory playback"
                    frame={frame}
                    frameCount={path.samples.length}
                    playing={playing}
                    onPlayingChange={(v) => {
                      if (v && !picked) onPick(active.offset)
                      setPlaying(v)
                    }}
                    onFrameChange={(i) => onPick(active.offset + i)}
                    frameLabel={
                      num(path.samples[frame][3], 3) + ' s · ' + num(frame + 1) + ' / ' + num(path.samples.length)
                    }
                    intervalMs={220}
                    loop={false}
                  />
                  <p className="text-[10px] text-muted-foreground">Steps through samples at a fixed rate.</p>
                </div>
              )}
              <KeyValueRows
                rows={[
                  scene.tracks.length > 1 && {
                    label: 'Active path',
                    value: <span className="break-all">{path.id}</span>,
                  },
                  { label: 'Positions', value: num(path.samples.length) },
                  { label: '3D path length', value: num(distance, 2) + ' m' },
                  { label: 'Duration', value: num(active.end - active.start, 3) + ' s' },
                ]}
              />
              {path.note && <p className="break-words text-[11px] text-muted-foreground">{path.note}</p>}
            </>
          )}
        </Section>
      )}
      {data.stations.length > 0 && (
        <Section title="Fixed scanners">
          <ToggleRow
            active={options.showStations}
            tone="teal"
            aria-label="Show scan stations"
            label="Scan stations"
            leading={
              <span className="size-3 rounded-full ring-1 ring-black/10" style={{ background: STATION_COLOUR }} />
            }
            trailing={num(data.stations.length)}
            onClick={() => patch({ showStations: !options.showStations })}
          />
          {scan && options.showStations && (
            <StyledSelect
              className={SELECT + ' w-full'}
              aria-label="Inspect station"
              value={stationIndex}
              onChange={(e) => onInspect(+e.target.value < 0 ? null : samples.length + Number(e.target.value))}
            >
              <option value={-1}>Select a station</option>
              {stations.map((station, i) => (
                <option key={station.id} value={i}>
                  {station.id} · {station.quality}
                </option>
              ))}
            </StyledSelect>
          )}
          <p className="text-[11px] leading-4 text-muted-foreground">
            The tip of each gold tripod marks the registered position. Its legs are symbolic.
          </p>
        </Section>
      )}
      <Section title="Registration">
        <div className="space-y-1 break-words">
          <p className="font-medium">{data.title}</p>
          <p className="text-muted-foreground">{data.frame}</p>
          {(data.paths.length > 0 || data.stations.some((s) => s.time !== undefined)) && (
            <p className="text-muted-foreground">{data.timeBase ?? 'Elapsed seconds'}</p>
          )}
        </div>
        <ToggleRow
          active={options.grid}
          tone="teal"
          label="Reference grid"
          onClick={() => patch({ grid: !options.grid })}
        />
        <p className="text-[11px] leading-4 text-muted-foreground">
          {data.source === 'synthetic'
            ? 'All locations, quality labels and pulse counts in this example are illustrative.'
            : 'The file supplies registration and quality. PGMaps does not verify alignment.'}{' '}
          The grid is a visual reference. All products share one XYZ frame in metres.
        </p>
        <details>
          <summary className="cursor-pointer font-medium text-teal-700 dark:text-teal-300">
            How to import your data
          </summary>
          <p className="mt-2 leading-5">
            Download the example and replace its data. Keep the format tag and use source “survey” for real products.
            Include stations, timed paths or a sparse occlusion grid. Path samples are [east, north, up, seconds] with
            strictly increasing times. Cell indices start at the grid origin. Omit products you do not have.
          </p>
          <p className="mt-1 text-muted-foreground">
            JSON up to 32 MiB. Files stay in this view and are discarded when you leave.
          </p>
        </details>
        {!scan && (data.stations.length > 0 || data.paths.length > 0) && (
          <Button
            size="field"
            variant="outline"
            touchSize="default"
            className={ACTION}
            onClick={() => patch({ mode: 'scans' })}
          >
            Inspect scanner positions
          </Button>
        )}
      </Section>
    </>
  )
}
