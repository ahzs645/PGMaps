import { cssPictureColour } from '@/lib/theme/picture'
import { StyledSelect } from '@/components/ui/styled-select'
import { useMemo, useState } from 'react'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useLine } from './transmission'
import { nowStep, timeSteps, winds, type Condition } from './scenario'

const speeds = [
  { label: '1×', intervalMs: 600 },
  { label: '2×', intervalMs: 300 },
  { label: '4×', intervalMs: 150 },
]
const ranges = ['6', '12', '24'].map((value) => ({ value, label: value + ' h' }))
interface TimelineProps {
  suspended: boolean
  step: number
  setStep: (step: number) => void
  onSelect: (condition: Condition) => void
}

export function SimulationTimeline({ suspended, step, setStep, onSelect }: TimelineProps) {
  const { events: riskEvents } = useLine()
  const [playing, setPlaying] = useState(false)
  const [window, setWindow] = useState({ start: 0, hours: 24 })
  const { start, hours } = window
  const end = start + hours * 4
  const buckets = useMemo(
    () =>
      timeSteps.slice(start, end + 1).map((bucket, i) => ({
        ...bucket,
        periodStart: i % (hours === 6 ? 4 : hours === 12 ? 8 : 12) === 0,
      })),
    [start, end, hours],
  )
  const next = riskEvents.find((event) => event.step > step)
  function changeRange(value: string) {
    const hours = Number(value)
    setPlaying(false)
    // Keep the current instant selected when changing the visible time range.
    const start = Math.max(0, Math.min(Math.floor(step / 4) * 4 - hours * 2, timeSteps.length - 1 - hours * 4))
    setWindow({ start, hours })
  }
  function jump(to: number, condition?: Condition) {
    setPlaying(false)
    if (to < start || to > end) setWindow({ start: 0, hours: 24 })
    setStep(to)
    if (condition) onSelect(condition)
  }
  return (
    <div className="cw-time">
      <MapTimeline
        placement="inline"
        className="cw-glass"
        buckets={buckets}
        values={winds}
        value={step - start}
        onValueChange={(index) => setStep(start + index)}
        playing={playing && !suspended}
        onPlayingChange={setPlaying}
        label="Simulation time"
        speeds={speeds}
        valueLabel="km/h"
        summary={
          <span className="cw-jumps">
            <span className="cw-axis-unit">Wind · km/h</span>
            <button
              className="cw-now"
              aria-label="Return to simulated now, 09:00"
              title="Simulated now · Aug 14, 09:00"
              aria-pressed={step === nowStep}
              onClick={() => jump(nowStep)}
            >
              Now
            </button>
            <SegmentedControl
              className="cw-range"
              size="sm"
              label="Time range"
              fullWidth={false}
              options={ranges}
              value={String(hours)}
              onChange={changeRange}
            />
            <StyledSelect
              className="cw-range-select"
              aria-label="Time range"
              value={hours}
              onChange={(e) => changeRange(e.target.value)}
            >
              {ranges.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </StyledSelect>
            {next && (
              <button
                className="cw-next"
                aria-label={`Next event, ${next.label}`}
                title={next.label}
                onClick={() => jump(next.step, next.condition)}
              >
                <i className="cw-dot" style={{ background: next.color }} />
                <span>
                  Next<span className="cw-next-detail"> · {next.condition.name}</span> {next.tickLabel}
                </span>
              </button>
            )}
          </span>
        }
        minLabelPx={55}
      />
      <div className="cw-events" role="group" aria-label="Risk changes">
        {riskEvents
          .filter((event) => event.step >= start && event.step <= end)
          .map((event) => (
            <button
              key={event.label}
              aria-label={event.label}
              title={event.label}
              aria-current={event.step === step ? 'time' : undefined}
              style={{
                left: ((event.step - start + 0.5) / buckets.length) * 100 + '%',
                color: cssPictureColour(event.color),
              }}
              onClick={() => jump(event.step, event.condition)}
            />
          ))}
      </div>
    </div>
  )
}
