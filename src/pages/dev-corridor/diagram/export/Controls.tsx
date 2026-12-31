import { Button } from '@/components/ui/button'
import { CheckboxField, FORM_INPUT_CLASS, NumberField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { canvasRecordingSupported } from '@/lib/mapRecording/canvasRecorder'
import { Hint, Section } from '../Fields'
import { months } from '../model'
import { clockText, minutes } from '../sun'
import type { Diagram } from '../useDiagram'
import {
  aspects,
  formats,
  isGeometry,
  layouts,
  modelLayers,
  washes,
  type Aspect,
  type Format,
  type Layout,
  type ModelLayer,
  type Options,
  type Paper,
} from './options'

type Props = { o: Options; set: (changes: Partial<Options>) => void; d: Diagram }
function TimeSlots({ o, set }: Props) {
  const max = o.layout === 'composite' || o.layout === 'seasons' ? 3 : 12
  return (
    <Section
      title="Local times"
      after={
        <Button size="xs" variant="ghost" onClick={() => set({ times: [540, 720, 900] })}>
          Reset times
        </Button>
      }
    >
      <div className="sd-three">
        {o.times.map((t, i) => (
          <input
            key={i}
            aria-label={'Time ' + (i + 1)}
            type="time"
            className={FORM_INPUT_CLASS}
            value={clockText(t)}
            onChange={(e) => {
              if (e.target.value) set({ times: o.times.map((v, j) => (i === j ? minutes(e.target.value) : v)) })
            }}
          />
        ))}
      </div>
      {max > 3 && (
        <div className="sd-pair">
          <Button
            size="xs"
            variant="outline"
            disabled={o.times.length >= max}
            onClick={() => {
              let t = ((o.times.at(-1) ?? 0) + 60) % 1440
              while (o.times.includes(t)) t = (t + 60) % 1440
              set({ times: [...o.times, t] })
            }}
          >
            Add time
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={o.times.length <= 1}
            onClick={() => set({ times: o.times.slice(0, -1) })}
          >
            Remove last
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => set({ times: Array.from({ length: 12 }, (_, i) => (i + 6) * 60) })}
          >
            All 12 hours
          </Button>
        </div>
      )}
    </Section>
  )
}
function Calendar({ o, set }: Props) {
  const day = (
    <NumberField
      label="Day of month"
      value={o.day}
      min={1}
      max={31}
      step={1}
      onValueChange={(day) => set({ day: Math.round(day) })}
    />
  )
  if (o.layout === 'seasons')
    return (
      <Section title="One sheet · 9 frames">
        {day}
        <Hint>
          Compare three local times in June, September and December of the study year. Each row uses the same camera and
          the nearest valid day.
        </Hint>
      </Section>
    )
  return (
    <Section title="Schedule">
      <CheckboxField label="Batch months" checked={o.batch} onCheckedChange={(batch) => set({ batch })} />
      {o.batch && (
        <>
          <div className="sd-three">
            {months.map((name, i) => (
              <Button
                key={i}
                size="xs"
                aria-pressed={o.months.includes(i)}
                variant={o.months.includes(i) ? 'default' : 'outline'}
                onClick={() =>
                  set({ months: o.months.includes(i) ? o.months.filter((m) => m !== i) : [...o.months, i] })
                }
              >
                {name}
              </Button>
            ))}
          </div>
          <div className="sd-pair">
            <Button size="xs" variant="outline" onClick={() => set({ months: [5, 8, 11] })}>
              Jun, Sep, Dec
            </Button>
            <Button size="xs" variant="outline" onClick={() => set({ months: months.map((_, i) => i) })}>
              All months
            </Button>
          </div>
          {day}
          <Hint>Short months use their final day. The year follows the study date.</Hint>
          {o.format === 'pdf' && (
            <CheckboxField
              label="One multi-page PDF"
              checked={o.multiple}
              onCheckedChange={(multiple) => set({ multiple })}
            />
          )}
        </>
      )}
    </Section>
  )
}
function ModelSettings({ o, set }: Props) {
  return (
    <>
      <Section title="Visible layers to include">
        {(Object.keys(modelLayers) as ModelLayer[]).map((key) => (
          <CheckboxField
            key={key}
            label={modelLayers[key]}
            checked={o.layers[key]}
            onCheckedChange={(v) => set({ layers: { ...o.layers, [key]: v } })}
          />
        ))}
      </Section>
      <Section title={o.format === 'dxf' ? 'CAD linework' : 'Model coordinates'}>
        {(o.format === 'obj' || o.format === 'stl') && (
          <StyledSelect
            aria-label="Up axis"
            value={o.upAxis}
            onValueChange={(v) => set({ upAxis: v === 'Z' ? 'Z' : 'Y' })}
          >
            <option value="Y">Y up · east, height, south</option>
            <option value="Z">Z up · east, north, height</option>
          </StyledSelect>
        )}
        {o.format === 'stl' && (
          <StyledSelect
            aria-label="STL units and scale"
            value={String(o.printScale)}
            onValueChange={(v) => set({ printScale: Number(v) })}
          >
            <option value="0">1:1 · metres</option>
            {[500, 1000, 2000, 2500, 5000, 10000].map((v) => (
              <option key={v} value={v}>
                1:{v} · print millimetres
              </option>
            ))}
          </StyledSelect>
        )}
        <Hint>
          {o.format === 'dxf'
            ? 'Local east, north and elevation in metres. Includes planar symbols, roof and base outlines, and solid object bounds.'
            : o.format === 'stl'
              ? 'Uncoloured triangle mesh. Most slicers expect Z up. Check the shell and intersections before printing.'
              : o.format === 'glb'
                ? 'Y up in metres. Includes object textures and masks. Select both terrain and roads to include the vector plan.'
                : 'Local metres. The ZIP contains an OBJ and its material file. Keep them together.'}
        </Hint>
        <Hint>
          Site geometry follows the selected boundary. Manual height overrides and exaggeration are included. Camera
          rotation, labels, vehicles and provider imagery are omitted.
        </Hint>
      </Section>
    </>
  )
}
export function Controls({ o, set, d }: Props) {
  const video = o.format === 'video',
    model = isGeometry(o.format),
    board = o.layout !== 'frame'
  function formatTo(value: string) {
    const format = value as Format
    const reset = isGeometry(format) || format === 'video'
    set({
      format,
      upAxis: format === 'stl' ? 'Z' : 'Y',
      ...(reset ? { layout: 'frame' } : {}),
      ...(format === 'video'
        ? { longSide: 1280, aspect: 'wide', orbit: !d.flat, cycle: d.flat }
        : format === 'pdf' && o.aspect === 'auto'
          ? { aspect: 'landscape' }
          : {}),
    })
  }
  return (
    <>
      <Section title="Format">
        <StyledSelect aria-label="Export format" value={o.format} onValueChange={formatTo}>
          {Object.entries(formats).map(([key, name]) => (
            <option key={key} value={key} disabled={key === 'video' && !canvasRecordingSupported()}>
              {name}
            </option>
          ))}
        </StyledSelect>
        {!model && !video && (
          <StyledSelect
            aria-label="Presentation layout"
            value={o.layout}
            onValueChange={(v) => {
              const layout = v as Layout
              set({
                layout,
                ...(layout !== 'frame' ? { aspect: layout === 'seasons' ? 'portrait' : 'landscape' } : {}),
                ...((layout === 'composite' || layout === 'seasons') && o.times.length !== 3
                  ? { times: [540, 720, 900] }
                  : {}),
              })
            }}
          >
            {Object.entries(layouts).map(([v, name]) => (
              <option key={v} value={v}>
                {name}
              </option>
            ))}
          </StyledSelect>
        )}
        {board && !model && !video && (
          <SegmentedControl
            label="Sheet theme"
            value={o.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: 'project', label: 'Current' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        )}
        {o.layout === 'analysis' && (
          <>
            <Hint>Adjust the background in each study. Featured layers keep their full colour.</Hint>
            {(
              [
                ['map', 'Map'],
                ['road', 'Road'],
                ['water', 'Water'],
                ['park', 'Green space'],
              ] as const
            ).map(([key, label]) => (
              <NumericRangeField
                key={key}
                label={label + ' opacity'}
                value={o.wash[key]}
                display={Math.round(o.wash[key] * 100) + '%'}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => set({ wash: { ...o.wash, [key]: value } })}
              />
            ))}
            <Button size="xs" variant="outline" onClick={() => set({ wash: washes })}>
              Reset background layers
            </Button>
          </>
        )}
        {o.layout === 'composite' && (
          <Hint>
            Three local times, with each shadow multiplied at 30%. Enable shadows in Studio for a visible comparison.
          </Hint>
        )}
      </Section>
      {model ? (
        <ModelSettings o={o} set={set} d={d} />
      ) : (
        <>
          <Section title="Output size">
            {o.format === 'pdf' && (
              <StyledSelect aria-label="Paper size" value={o.paper} onValueChange={(v) => set({ paper: v as Paper })}>
                <option value="a4">A4</option>
                <option value="a3">A3</option>
                <option value="a2">A2</option>
                <option value="letter">Letter</option>
                <option value="tabloid">Tabloid</option>
              </StyledSelect>
            )}
            <div className="sd-pair">
              <StyledSelect
                aria-label="Aspect ratio"
                value={o.aspect}
                onValueChange={(v) => set({ aspect: v as Aspect })}
              >
                {Object.entries(aspects).map(([v, name]) => (
                  <option key={v} value={v}>
                    {name}
                  </option>
                ))}
              </StyledSelect>
              <StyledSelect
                aria-label="Resolution"
                value={String(o.longSide)}
                onValueChange={(v) => set({ longSide: Number(v) })}
              >
                {(video ? [720, 1280, 1920, 2560, 3840] : [1024, 1280, 1920, 2048, 3072, 3840, 4096]).map((v) => (
                  <option key={v} value={v}>
                    {v} px
                  </option>
                ))}
              </StyledSelect>
            </div>
            {(o.format === 'pdf' || o.format === 'jpeg') && (
              <NumericRangeField
                label="Image quality"
                min={0.5}
                max={1}
                step={0.01}
                value={o.quality}
                display={Math.round(o.quality * 100) + '%'}
                onChange={(quality) => set({ quality })}
              />
            )}
            {!board && (
              <CheckboxField label="Include notes" checked={o.notes} onCheckedChange={(notes) => set({ notes })} />
            )}
          </Section>
          {video && (
            <Section title="Video">
              <NumericRangeField
                label="Duration"
                unit="s"
                min={2}
                max={90}
                step={1}
                value={o.duration}
                onChange={(duration) => set({ duration })}
              />
              <CheckboxField
                label="Rotate 360°"
                disabled={d.flat}
                checked={o.orbit}
                onCheckedChange={(orbit) => set({ orbit })}
              />
              <CheckboxField
                label="Animate shadows through the day"
                checked={o.cycle}
                onCheckedChange={(cycle) => set({ cycle })}
              />
              {o.cycle && (
                <div className="sd-pair">
                  <NumberField
                    label="Start hour"
                    value={o.start}
                    min={0}
                    max={23}
                    step={1}
                    onValueChange={(start) => set({ start })}
                  />
                  <NumberField
                    label="End hour"
                    value={o.end}
                    min={1}
                    max={24}
                    step={1}
                    onValueChange={(end) => set({ end })}
                  />
                </div>
              )}
              <CheckboxField
                label="Prepare frames before recording"
                checked={o.smooth}
                onCheckedChange={(smooth) => set({ smooth })}
              />
              {o.smooth && (
                <Hint>
                  Uses more preparation time to keep camera and shadow motion smooth on slower devices. For long
                  recordings, use 1280 px or lower.
                </Hint>
              )}
              <Hint>
                Keep this tab visible during recording. The browser chooses MP4 or WebM and manages hardware encoding.
              </Hint>
            </Section>
          )}
          {(o.layout === 'sequence' ||
            o.layout === 'seasons' ||
            o.layout === 'composite' ||
            (o.batch && o.layout === 'frame' && !video)) && <TimeSlots o={o} set={set} d={d} />}
          <Calendar o={o} set={set} d={d} />
        </>
      )}
    </>
  )
}
