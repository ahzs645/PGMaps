import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import type { CityClock } from './useCity'
import { sceneTime } from './scenario'
import type { CityMode } from './types'

export function CityTimeline({ mode, ready, clock }: { mode: CityMode; ready: boolean; clock: CityClock }) {
  const { end, rate, time, playing, seek, setPlaying, setRate } = clock
  const label = sceneTime(mode, time)
  const step = mode === 'quake' ? 0.1 : 1
  const advance = (sign: number) => seek(mode === 'rain' ? Math.floor(time) + sign : time + step * sign)
  return (
    <div className="ws-city-timeline">
      <div className="ws-city-play">
        <Button
          aria-label="Step back"
          variant="ghost"
          size="icon"
          onClick={() => advance(-1)}
          disabled={!ready || time === 0}
        >
          <ChevronLeft />
        </Button>
        <Button
          aria-label={playing ? 'Pause simulation' : 'Play simulation'}
          size="icon"
          onClick={() => setPlaying(!playing)}
          disabled={!ready}
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </Button>
        <Button
          aria-label="Step forward"
          variant="ghost"
          size="icon"
          onClick={() => advance(1)}
          disabled={!ready || time >= end}
        >
          <ChevronRight />
        </Button>
        <StyledSelect
          aria-label="Simulation speed"
          className="ws-select"
          value={String(rate)}
          onChange={(e) => setRate(Number(e.target.value))}
        >
          {[0.25, 0.5, 1, 2, 4].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </StyledSelect>
      </div>
      <div className="ws-city-time">
        <span>Simulation time</span>
        <strong>{label}</strong>
      </div>
      <div className="ws-city-track">
        <input
          type="range"
          aria-label="Simulation time"
          aria-valuetext={label}
          min={0}
          max={end}
          step={mode === 'rain' ? 1 : 0.1}
          value={mode === 'rain' ? Math.floor(time) : Math.round(time * 10) / 10}
          onChange={(e) => seek(Number(e.target.value))}
          disabled={!ready}
        />
        <div>
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i}>
              {(i * end) / 4}
              {mode === 'rain' ? ' min' : ' s'}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
