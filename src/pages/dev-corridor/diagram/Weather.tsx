import { useState } from 'react'
import { Play, Pause, Wind as WindIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ColorField } from '@/components/ui/color-field'
import { NumberField, NullableNumberField } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { readStatus, settledSuccess } from '@/lib/state/results'
import { type Diagram } from './useDiagram'
import { months, seasons, type Wind } from './model'
import { bearingName, clockText, monthDate, offsetText } from './sun'
import { DateTime, Hint, Inks, Layers, Ranges, Section } from './Fields'
import { windAtom } from './state/web'
import { createItem, nextId } from './items'

function SolarMonths({ d }: { d: Diagram }) {
  const { style: s } = d.p
  const update = (index: number, update: Partial<(typeof s.months)[number]>) => {
    d.style({ months: s.months.map((m, i) => (i === index ? { ...m, ...update } : m)) }, 'month-' + index)
  }
  return (
    <Section
      title="Compare monthly paths"
      after={
        <Button
          variant="ghost"
          size="xs"
          onClick={() => d.style({ months: s.months.map((m) => ({ ...m, show: false })) })}
        >
          Clear
        </Button>
      }
    >
      <Hint>Pick a day and colour for each path. Shorter months use their last day. The study date is drawn once.</Hint>
      {months.map((label, i) => {
        const m = s.months[i]
        return (
          <div key={label} className="sd-month">
            <Button
              variant={m.show ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={m.show}
              onClick={() => update(i, { show: !m.show })}
            >
              {label}
            </Button>
            <NumberField
              aria-label={label + ' day'}
              label="Day"
              value={m.day}
              min={1}
              max={31}
              step={1}
              precision={0}
              onValueChange={(v) => update(i, { day: Math.round(v) })}
            />
            <ColorField
              label={label + ' path colour'}
              value={m.colour}
              onChange={(v) => {
                if (v) update(i, { colour: v })
              }}
              resettable={false}
              presetDisplay="picker"
            />
            <Button size="xs" variant="ghost" onClick={() => d.time({ date: monthDate(d.clock.date, i, m.day) })}>
              Set date
            </Button>
          </div>
        )
      })}
    </Section>
  )
}
function Shadows({ d }: { d: Diagram }) {
  const s = d.p.style
  return (
    <Section title="Shadows">
      <div className="sd-toggles">
        <ToggleRow
          label="Ground"
          active={s.groundShadows}
          onClick={() => d.style({ groundShadows: !s.groundShadows })}
        />
        <ToggleRow label="Faces" active={s.faceShadows} onClick={() => d.style({ faceShadows: !s.faceShadows })} />
      </div>
      <Ranges d={d} fields={[['shadow', 'Shadow intensity', 0, 1, 0.01, '%']]} />
      <SegmentedControl
        label="Shadow quality"
        value={s.quality}
        options={[
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
        ]}
        onChange={(quality) => d.style({ quality })}
      />
      <Hint>
        {d.sun.altitude <= 0
          ? 'The sun is below the horizon. Shadows are off.'
          : 'Shadows follow the site clock, even with the sun path hidden.'}
      </Hint>
    </Section>
  )
}
export function SunControls({ d }: { d: Diagram }) {
  const { p, clock, day, sun } = d
  const offset = day.offsetAt(sun.moment)
  const { events } = day
  const hours = events.daylightMs / 3600000
  return (
    <>
      <Section
        title="Solar position"
        after={
          <Button size="xs" variant="ghost" onClick={() => d.play(!d.playing)}>
            {d.playing ? <Pause /> : <Play />} {d.playing ? 'Pause' : 'Play'}
          </Button>
        }
      >
        <DateTime d={d} />
        <div className="sd-counts">
          <span>
            <strong>{sun.altitude.toFixed(1)}°</strong> altitude
          </span>
          <span>
            <strong>{sun.azimuth.toFixed(1)}°</strong> azimuth
          </span>
          <span>
            <strong>{hours.toFixed(1)} h</strong> daylight
          </span>
        </div>
        <div className="sd-pair">
          {seasons.map(({ label, suffix }) => (
            <Button
              key={suffix}
              size="xs"
              variant={clock.date.endsWith(suffix) ? 'secondary' : 'outline'}
              onClick={() => d.time({ date: clock.date.slice(0, 5) + suffix })}
            >
              {label}
            </Button>
          ))}
        </div>
        <Hint>Season shortcuts use approximate calendar dates. Solar noon here is {clockText(day.noonMinute)}.</Hint>
      </Section>
      <Section title="Time zone" after={<span>{offsetText(offset)}</span>}>
        <SegmentedControl
          label="Time zone mode"
          value={clock.offset === null ? 'auto' : 'manual'}
          options={[
            { value: 'auto', label: 'Automatic' },
            { value: 'manual', label: 'Manual' },
          ]}
          onChange={(v) => d.time({ offset: v === 'auto' ? null : offset, dst: false })}
        />
        {clock.offset === null ? (
          <Hint>{p.site.zone} · Daylight saving follows local rules.</Hint>
        ) : (
          <>
            <NumberField
              label="Base UTC offset"
              unit="h"
              min={-12}
              max={14}
              step={0.25}
              value={clock.offset}
              onValueChange={(v) => d.time({ offset: v })}
            />
            <ToggleRow label="Daylight saving (+1 h)" active={clock.dst} onClick={() => d.time({ dst: !clock.dst })} />
          </>
        )}
        {sun.minute !== clock.minute && (
          <Hint>That minute falls in a clock change. The diagram shows {sun.time} local time.</Hint>
        )}
      </Section>
      <Section title="Sun path">
        <Layers d={d} keys={['sun', 'compass', 'labels', 'dome', 'hours', 'rings']} />
        <Inks d={d} keys={['sun', 'path', 'text', 'hour', 'compass', 'sky']} />
        <Ranges
          d={d}
          fields={[
            ['sunScale', 'Path radius', 0.2, 1.4, 0.02, '×'],
            ['sunSize', 'Sun size', 0.3, 4, 0.1, '×'],
            ['line', 'Path thickness', 0.2, 6, 0.1],
            ['compassLine', 'Compass thickness', 0.2, 5, 0.1],
            ['dash', 'Sun dash length', 0, 20, 1],
          ]}
        />
      </Section>
      <Shadows d={d} />
      <SolarMonths d={d} />
    </>
  )
}

function ModelReading({ d }: { d: Diagram }) {
  const [request, read] = useOwnedRun(windAtom)
  const [asked, ask] = useState(false)
  const { loading, error } = readStatus(request)
  const response = settledSuccess(request)
  const model = response?.site === d.p.site ? response.model : undefined
  return (
    <Section title="Current conditions">
      <Hint>
        Open-Meteo provides a current model estimate for the mapped site. It is independent of the study date.
        Coordinates are rounded to two decimals.
      </Hint>
      <Button
        size="sm"
        variant="outline"
        disabled={asked && loading}
        onClick={() => {
          ask(true)
          read(d.p.site)
        }}
      >
        <WindIcon />
        {asked && loading ? 'Checking the model…' : 'Get a model estimate'}
      </Button>
      {asked && error && <p role="alert">{error}</p>}
      {model && (
        <>
          <Hint>
            {new Date(model.asOf).toISOString().slice(0, 16).replace('T', ' ')} UTC · {model.temperature.toFixed(1)} °C
            · {bearingName(model.bearing)} {model.speed.toFixed(1)} m/s
          </Hint>
          <Button
            size="sm"
            onClick={() => {
              const { speed, bearing, temperature, humidity, asOf } = model
              d.patch({
                wind: { ...d.p.wind, primary: { speed, bearing, enabled: true }, temperature, humidity, asOf },
                style: { ...d.p.style, show: { ...d.p.style.show, wind: true } },
              })
            }}
          >
            Use this estimate
          </Button>
        </>
      )}
      <a className="sd-link" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Weather data by Open-Meteo
      </a>
    </Section>
  )
}
export function WindControls({ d }: { d: Diagram }) {
  const { p } = d,
    { wind, style: s } = p
  function update(changes: Partial<Wind>, key?: string) {
    d.patch({ wind: { ...wind, ...changes, asOf: changes.secondary ? wind.asOf : null } }, key)
  }
  function place() {
    const arrows = [wind.primary, wind.secondary].flatMap((w, i) => {
      if (!w.enabled || !w.speed) return []
      const angle = (w.bearing * Math.PI) / 180
      return [
        {
          ...createItem(p, 'wind', d.group.id, nextId(), [
            Math.sin(angle) * p.radius * 0.72,
            -Math.cos(angle) * p.radius * 0.72,
          ]),
          name: bearingName(w.bearing) + ' wind · ' + w.speed.toFixed(1) + ' m/s',
          colour: i ? s.ink.breeze : s.ink.wind,
          angle: (w.bearing + 180) % 360,
          d: p.radius * Math.min(0.7, 0.23 + w.speed * 0.05) * s.windScale,
          y: 0.12 * p.radius,
        },
      ]
    })
    d.add(arrows, { style: { ...s, show: { ...s.show, wind: false, objects: true } } })
  }
  return (
    <>
      <Section
        title="Wind arrows"
        after={
          <Button variant="ghost" size="xs" onClick={() => d.move(!d.animate)}>
            {d.animate ? <Pause /> : <Play />}
            {d.animate ? 'Pause' : 'Animate'}
          </Button>
        }
      >
        <Layers d={d} keys={['wind', 'labels']} />
        <Hint>
          {wind.asOf
            ? 'Open-Meteo estimate · ' + new Date(wind.asOf).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
            : 'Manual scenario · These values are illustrative.'}{' '}
          Direction is where wind comes from.
        </Hint>
        <Ranges d={d} fields={[['windScale', 'Arrow scale', 0.25, 3, 0.05, '×']]} />
        <Inks d={d} keys={['wind', 'breeze']} />
      </Section>
      {(['primary', 'secondary'] as const).map((key) => {
        const w = wind[key]
        const name = key === 'primary' ? 'Primary' : 'Secondary'
        const change = (v: Partial<typeof w>, merge?: string) => update({ [key]: { ...w, ...v } }, merge && key + merge)
        return (
          <Section
            key={key}
            title={name + ' wind'}
            after={
              <Button
                variant={w.enabled ? 'secondary' : 'outline'}
                size="xs"
                aria-pressed={w.enabled}
                onClick={() => change({ enabled: !w.enabled })}
              >
                {w.enabled ? 'On' : 'Off'}
              </Button>
            }
          >
            <NumericRangeField
              label="From"
              value={w.bearing}
              min={0}
              max={360}
              step={1}
              display={w.bearing.toFixed(0) + '° · ' + bearingName(w.bearing)}
              onChange={(bearing) => change({ bearing }, 'bearing')}
            />
            <div className="sd-directions">
              {Array.from({ length: 8 }, (_, i) => (
                <Button
                  key={i}
                  size="xs"
                  variant={w.bearing % 360 === i * 45 ? 'secondary' : 'ghost'}
                  onClick={() => change({ bearing: i * 45 })}
                >
                  {bearingName(i * 45)}
                </Button>
              ))}
            </div>
            <NumberField
              label="Wind speed"
              min={0}
              max={120}
              step={0.1}
              value={w.speed}
              precision={2}
              unit="m/s"
              onValueChange={(speed) => change({ speed }, 'speed')}
            />
          </Section>
        )
      })}
      <Section title="Weather notes">
        <div className="sd-pair">
          <NullableNumberField
            label="Temperature"
            value={wind.temperature}
            min={-100}
            max={90}
            step={0.1}
            unit="°C"
            onValueChange={(temperature) => update({ temperature }, 'temperature')}
          />
          <NullableNumberField
            label="Humidity"
            value={wind.humidity}
            min={0}
            max={100}
            step={1}
            unit="%"
            onValueChange={(humidity) => update({ humidity }, 'humidity')}
          />
        </div>
        <Hint>
          {wind.primary.enabled && wind.primary.speed > 0
            ? 'Primary wind travels toward ' +
              bearingName((wind.primary.bearing + 180) % 360) +
              ' at ' +
              (wind.primary.speed * 3.6).toFixed(1) +
              ' km/h.'
            : 'No primary wind shown.'}{' '}
          Arrows indicate direction and relative speed. Buildings do not alter the flow.
        </Hint>
        <Button
          size="sm"
          variant="outline"
          onClick={place}
          disabled={![wind.primary, wind.secondary].some((w) => w.enabled && w.speed)}
        >
          Convert arrows to objects
        </Button>
      </Section>
      <ModelReading d={d} key={p.site.lat + ',' + p.site.lng} />
    </>
  )
}
