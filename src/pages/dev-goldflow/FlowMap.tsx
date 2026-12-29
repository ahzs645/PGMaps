import { useCallback, useEffect, useMemo, useState } from 'react'
import { ScatterplotLayer } from '@deck.gl/layers'
import { useDeckOverlay } from '@/components/ui/map-deck'
import { useMap } from '@/components/ui/map'
import { MapPaneLegend } from '@/components/ui/map-key'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import type { Study } from '@/lib/goldflow/study'
import { EXITED, restingByReach, UNRELEASED, type TransportRun } from '@/lib/goldflow/transport'
import type { Flow } from '@/lib/goldflow/water'
import { CreekMap, type ReachLook } from './CreekMap'
import { digits, FIELD, flatPlace, flowText, RAMP, rampColor, STATE_LOOK, timeText } from './look'

/** What the creek can be coloured by. */
const SHADES = {
  resting: { label: 'Grains at rest at the end', unit: '', places: 0 },
  speed: { label: 'Water speed', unit: 'm/s', places: 2 },
  depth: { label: 'Water depth', unit: 'm', places: 2 },
  shear: { label: 'Pull on the bed', unit: 'Pa', places: 1 },
} as const

/** Seconds a whole run takes to play. */
const PLAY_S = 20

const rgb = STATE_LOOK.map(({ color }) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)))

function Grains({ study, run, time, size }: { study: Study; run: TransportRun; time: number; size: number | null }) {
  const { isLoaded } = useMap()
  const place = useMemo(() => flatPlace(study), [study])
  const layer = useMemo(() => {
    const { times, positions, states } = run
    const count = run.size.length
    const at = (time / times[times.length - 1]) * (times.length - 1)
    const frame = Math.min(times.length - 2, Math.max(0, Math.floor(at)))
    const share = Math.min(1, at - frame)
    const shown = frame + Math.round(share)
    const where = new Float64Array(count * 2)
    const colors = new Uint8Array(count * 4)
    for (let grain = 0; grain < count; grain++) {
      const [from, to] = [(frame * count + grain) * 2, ((frame + 1) * count + grain) * 2]
      const x = positions[from] + (positions[to] - positions[from]) * share
      const y = positions[from + 1] + (positions[to + 1] - positions[from + 1]) * share
      where.set(place(x, y), grain * 2)
      const state = states[shown * count + grain]
      const hidden = state === UNRELEASED || state === EXITED || (size !== null && run.size[grain] !== size)
      colors.set([...rgb[state], hidden ? 0 : 230], grain * 4)
    }
    return new ScatterplotLayer({
      id: 'goldflow-grains',
      data: {
        length: count,
        attributes: { getPosition: { value: where, size: 2 }, getFillColor: { value: colors, size: 4 } },
      },
      radiusUnits: 'pixels',
      getRadius: 2.6,
    })
  }, [run, time, size, place])
  const overlay = useDeckOverlay({ onAttach: (deck) => deck.setProps({ layers: [layer] }) })
  useEffect(() => {
    if (isLoaded) overlay.current?.setProps({ layers: [layer] })
  }, [overlay, layer, isLoaded])
  return null
}

export function FlowMap({
  study,
  run,
  water,
  size,
  loading,
}: {
  study: Study
  run: TransportRun
  water: Flow
  size: number | null
  loading: boolean
}) {
  const duration = run.times[run.times.length - 1]
  const [clock, setClock] = useState({ time: duration, playing: false })
  const [shade, setShade] = useState<keyof typeof SHADES>('resting')
  const { playing } = clock
  const time = Math.min(clock.time, duration)
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let next = requestAnimationFrame(function step(now) {
      const passed = ((now - last) / 1000 / PLAY_S) * duration
      last = now
      setClock((was) => ({ time: Math.min(duration, was.time + passed), playing: was.time + passed < duration }))
      next = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(next)
  }, [playing, duration])

  const { values, most } = useMemo(() => {
    const found = shade === 'resting' ? restingByReach(run, study.network.reaches.length, size) : water[shade]
    return { values: found, most: Math.max(0, ...found) }
  }, [shade, water, run, study, size])
  const look = useCallback<ReachLook>(
    (reach) => ({
      color: rampColor(most ? values[reach] / most : 0),
      rows: [[SHADES[shade].label, `${digits(values[reach], SHADES[shade].places)} ${SHADES[shade].unit}`.trim()]],
    }),
    [values, most, shade],
  )
  const { label, unit, places } = SHADES[shade]
  return (
    <TilePane
      title="Map"
      className="p-2"
      loading={loading}
      aside={flowText(run.discharge)}
      help="Each dot is one modelled grain, not gold anyone has found. Grains slide along each reach’s middle line; the model does not say where they lie across the channel."
      heading={
        <label className="flex min-w-0 items-center gap-2 pl-1 text-xs font-medium">
          <span className="shrink-0">Creek shows</span>
          <StyledSelect
            aria-label="Colour the creek by"
            value={shade}
            onChange={(event) => setShade(event.target.value as keyof typeof SHADES)}
            className={`${FIELD} w-44 min-w-0`}
          >
            {Object.entries(SHADES).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </StyledSelect>
        </label>
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <CreekMap study={study} look={look}>
            <Grains study={study} run={run} time={time} size={size} />
            <MapPaneLegend
              legend={{
                title: 'Grains',
                items: STATE_LOOK.slice(1, 5).map((item) => ({ ...item, shape: 'dot' as const })),
                scale: {
                  colors: RAMP,
                  label: unit ? `${label} (${unit})` : label,
                  minLabel: '0',
                  maxLabel: digits(most, most < 10 ? places : 0),
                  description: `Creek colours from 0 to ${digits(most, places)}`,
                },
              }}
            />
          </CreekMap>
          <PlaybackControls
            mode="continuous"
            label="Play the run"
            seekLabel="Time into the run"
            value={time}
            max={duration}
            step={duration / (run.times.length - 1)}
            formatValue={timeText}
            playing={playing}
            onPlayingChange={(play) => setClock({ time: play && time >= duration ? 0 : time, playing: play })}
            onValueChange={(next) => setClock((was) => ({ ...was, time: next }))}
          />
        </div>
      )}
    </TilePane>
  )
}
