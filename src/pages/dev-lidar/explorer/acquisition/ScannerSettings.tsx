import { useEffect, useMemo } from 'react'
import { PlaybackControls } from '@pgmaps/geo-toolkit/ui'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { RAMPS, type Ramp } from '../attributes'
import { ACTION, ScaleBar, SELECT } from '../DisplayControls'
import type { SceneExtras } from '../extras/useSceneExtras'
import { PlacementNote, takeCard, zoomTo } from '../structure/LayerFile'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import type { Acquisition } from './acquisition'
import { pathLength, STATION_COLOUR, type ScannerOptions } from './scene'

function TrajectoryPicker({
  data,
  options,
  patch,
}: {
  data: Acquisition
  options: ScannerOptions
  patch: (changes: Partial<ScannerOptions>) => void
}) {
  const visible = options.showPath ? options.paths : []
  function show(indices: number[], preferred = options.active) {
    if (!indices.length) return patch({ showPath: false })
    const paths = data.paths.map((_, i) => i).filter((i) => indices.includes(i))
    patch({ paths, active: paths.includes(preferred) ? preferred : paths[0], showPath: true })
  }
  return (
    <>
      <StyledSelect
        className={SELECT + ' w-full'}
        aria-label="Active trajectory"
        value={options.active}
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
      <details>
        <summary className="cursor-pointer py-1 font-medium">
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
            onClick={() => show([options.active])}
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

export function ScannerSettings({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const { acquisition, scanner: layer } = extras
  const { scannerOptions: options, setScanner: patch, items, item, playing, setPlaying, placement, box } = acquisition
  const data = acquisition.source.file?.data
  const active = items?.tracks.find((t) => t.index === options?.active)
  const path = active?.path
  const distance = useMemo(() => (path ? pathLength(path.samples) : 0), [path])
  // The timer belongs to the controls below, so a folded row must not stay in the playing state.
  useEffect(() => () => setPlaying(false), [setPlaying])
  if (!options || !items || !data || !placement) return null
  const { tracks, samples, stations, domain, timeline } = items
  const picked = item === null ? undefined : items.trackAt(item)
  const frame = picked && item !== null ? item - picked.offset : 0
  /** The first pick made here closes the card of anything else. */
  const begin = () => {
    layer.show(true)
    if (item === null) takeCard(c, extras)
  }
  const inspect = (next: number) => {
    begin()
    acquisition.pickItem(next)
  }
  return (
    <>
      <PlacementNote
        c={c}
        synthetic={acquisition.synthetic}
        placement={placement}
        onChange={acquisition.setChoice}
        onLook={box ? () => zoomTo(c, extras, box) : undefined}
      />
      {active && path && timeline && domain && (
        <section aria-label="Scanner paths" className="space-y-2">
          {data.paths.length > 1 && <TrajectoryPicker data={data} options={options} patch={patch} />}
          <ToggleRow
            active={options.showPath}
            tone="teal"
            label={tracks.length > 1 ? 'Scanner paths' : path.id}
            aria-label="Show paths"
            description={
              tracks.length > 1
                ? tracks.length + ' trajectories'
                : path.quality === 'estimated'
                  ? 'Estimated trajectory'
                  : 'Measured trajectory'
            }
            leading={<span className="h-1.5 w-5 rounded-sm" style={{ background: timeline.gradient }} />}
            onClick={() => patch({ showPath: !options.showPath })}
          />
          {options.showPath && (
            <>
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
              {tracks.length > 1 && (
                <p className="break-words text-[11px] text-muted-foreground">
                  Shared file times · {data.timeBase ?? 'Elapsed seconds'}. Check that the paths use the same clock.
                </p>
              )}
              <div className="space-y-1.5 rounded-md border p-2">
                <PlaybackControls
                  label="Trajectory playback"
                  frame={frame}
                  frameCount={path.samples.length}
                  playing={playing}
                  onPlayingChange={(on) => {
                    if (on && !picked) {
                      begin()
                      acquisition.step(active.offset)
                    }
                    setPlaying(on)
                  }}
                  onFrameChange={(i) => {
                    begin()
                    acquisition.step(active.offset + i)
                  }}
                  frameLabel={
                    num(path.samples[frame][3], 3) + ' s · ' + num(frame + 1) + ' / ' + num(path.samples.length)
                  }
                  intervalMs={220}
                  loop={false}
                />
                <p className="text-[11px] text-muted-foreground">Steps through samples at a fixed rate.</p>
              </div>
              <KeyValueRows
                rows={[
                  tracks.length > 1 && { label: 'Active path', value: <span className="break-all">{path.id}</span> },
                  { label: 'Positions', value: num(path.samples.length) },
                  { label: '3D path length', value: num(distance, 2) + ' m' },
                  { label: 'Duration', value: num(active.end - active.start, 3) + ' s' },
                ]}
              />
              {path.note && <p className="break-words text-[11px] text-muted-foreground">{path.note}</p>}
            </>
          )}
        </section>
      )}
      {data.stations.length > 0 && (
        <section aria-label="Fixed scanners" className="space-y-2">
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
          {options.showStations && (
            <StyledSelect
              className={SELECT + ' w-full'}
              aria-label="Inspect station"
              value={item === null || item < samples.length ? -1 : item - samples.length}
              onChange={(e) => {
                const index = +e.target.value
                if (index < 0) acquisition.pickItem(null)
                else inspect(samples.length + index)
              }}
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
            The top of each gold tripod marks the position in the file. Its size and legs are symbolic.
          </p>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="tabular-nums text-muted-foreground">
          {num(samples.length)} samples · {num(stations.length)} {stations.length === 1 ? 'station' : 'stations'}
        </span>
        <Button
          size="field"
          variant="outline"
          touchSize="default"
          className={ACTION}
          disabled={!items.count}
          onClick={() => inspect(0)}
        >
          Inspect first
        </Button>
      </div>
      {!items.count && (
        <InlineAlert>
          Scanner positions are hidden.{' '}
          <TextButton onClick={() => patch({ showPath: true, showStations: true, paths: data.paths.map((_, i) => i) })}>
            Show all
          </TextButton>
        </InlineAlert>
      )}
    </>
  )
}
