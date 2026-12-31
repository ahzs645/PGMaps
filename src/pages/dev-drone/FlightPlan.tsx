import { useState } from 'react'
import { BatteryCharging, ClipboardCheck, Drone, SlidersHorizontal } from 'lucide-react'
import { NullableNumberField, NumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { compareWeather, endurance, matchingHours, type Aircraft, type Limits } from './planning'
import { clock, formatReading, type Sample, type Site, type Height } from './weather'

const fields = [
  ['windMs', 'Max wind · m/s', 0],
  ['rainMm', 'Max rain/snow · mm', 0],
  ['minC', 'Min temp · °C', undefined],
  ['maxC', 'Max temp · °C', undefined],
  ['visibilityKm', 'Min visibility · km', 0],
  ['kp', 'Max Kp', 0],
] as const

export function AircraftPanel({
  models,
  model,
  onModel,
  limits,
  onLimits,
  failed,
  retry,
}: {
  models: Aircraft[] | null | undefined
  model?: Aircraft
  onModel: (id: string) => void
  limits: Limits
  onLimits: (next: Limits) => void
  failed: boolean
  retry: () => void
}) {
  return (
    <>
      <SidebarSection icon={Drone} title="Aircraft profile" className="space-y-3">
        <SelectField label="Aircraft model" value={model?.id ?? ''} onChange={(e) => onModel(e.target.value)}>
          <option value="">Custom · enter limits below</option>
          {models?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.brand} {m.model}
            </option>
          ))}
        </SelectField>
        {failed && (
          <InlineAlert tone="error">
            Model database unavailable.{' '}
            <button className="underline" onClick={retry}>
              Retry
            </button>
          </InlineAlert>
        )}
        {models === undefined && <InlineAlert loading>Loading aircraft…</InlineAlert>}
        {model && (
          <>
            <StatGroup
              size="sm"
              columns={2}
              variant="tiles"
              items={[
                { label: 'Wind resistance', value: formatReading(model.windMs, 'm/s', 2) },
                { label: 'Operating range', value: (model.minC ?? '—') + ' to ' + (model.maxC ?? '—') + ' °C' },
                {
                  label: 'Weight',
                  value:
                    model.weightG === null
                      ? '—'
                      : (model.weightQualifier === 'under' ? '< ' : model.weightQualifier === 'approx' ? '≈ ' : '') +
                        model.weightG +
                        ' g',
                },
                { label: 'Rated flight time', value: formatReading(model.minutes, 'min', 0) },
              ]}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              {model.note}{' '}
              <a target="_blank" rel="noreferrer" className="underline" href={model.source}>
                Check specification
              </a>
            </p>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          Verify actual takeoff weight with accessories and the manual for your configuration. Wind resistance is a test
          rating. Leave a margin for return flight.
        </p>
      </SidebarSection>
      <SidebarSection title="Pilot limits" icon={SlidersHorizontal} className="space-y-3">
        <p className="text-xs text-muted-foreground">
          The stricter of your settings and published limits applies. Blanks add no check. Precipitation covers the
          preceding hour. Pilot limits persist across aircraft changes.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {fields.map(([key, label, min]) => (
            <NullableNumberField
              key={key}
              label={label}
              value={limits[key]}
              placeholder="Unset"
              step={0.1}
              min={min}
              max={key === 'kp' ? 9 : undefined}
              onValueChange={(v) => onLimits({ ...limits, [key]: v })}
            />
          ))}
        </div>
      </SidebarSection>
      <Battery key={model?.id ?? 'manual'} model={model} />
    </>
  )
}

function Battery({ model }: { model?: Aircraft }) {
  const [minutes, setMinutes] = useState<number | null>(model?.minutes ?? null)
  const [packs, setPacks] = useState(1),
    [reserve, setReserve] = useState(25),
    [loss, setLoss] = useState(0)
  const estimate = endurance(minutes, packs, reserve, loss)
  return (
    <SidebarSection title="Battery estimate" icon={BatteryCharging} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <NullableNumberField label="Minutes per pack" min={1} step={1} value={minutes} onValueChange={setMinutes} />
        <NumberField label="Charged packs" min={1} step={1} value={packs} onValueChange={setPacks} />
        <NumberField label="Reserve · %" min={0} max={100} step={1} value={reserve} onValueChange={setReserve} />
        <NumberField label="Extra loss · %" min={0} max={100} step={1} value={loss} onValueChange={setLoss} />
      </div>
      {estimate ? (
        <StatGroup
          size="sm"
          variant="tiles"
          columns={2}
          items={[
            { label: 'Per pack', value: formatReading(estimate.perPack, 'min') },
            { label: 'Across all flights', value: formatReading(estimate.total, 'min') },
          ]}
        />
      ) : (
        <InlineAlert>Enter flight minutes and a whole number of packs.</InlineAlert>
      )}
      <p className="text-xs text-muted-foreground">
        Starts with the rated maximum when available. Substitute measured endurance and any additional loss from cold,
        payload or battery wear. Reserve applies after loss. Allow for the return trip.
      </p>
    </SidebarSection>
  )
}

export function Comparison({
  sample,
  start,
  end,
  hour,
  height,
  model,
  limits,
  at,
  now,
  onHour,
  onEdit,
}: {
  sample: Sample
  start: number
  end: number
  hour: number
  height: Height
  model?: Aircraft
  limits: Limits
  at: (t: number) => { value: number } | null
  now: number
  onHour: (v: number) => void
  onEdit?: () => void
}) {
  const times = sample.hourly.time.slice(start, end)
  const checks = times.map((stamp, i) => compareWeather(sample, i + start, height, limits, at(stamp)?.value ?? null))
  const check = checks[hour - start]
  const runs = matchingHours(
    times,
    checks.map((c) => c.matches),
    now,
  )
  const conflict = limits.minC !== null && limits.maxC !== null && limits.minC > limits.maxC
  return (
    <div className="space-y-2 rounded-lg border p-3 text-xs leading-5">
      <div className="flex items-center justify-between gap-2">
        <strong>{model ? model.brand + ' ' + model.model : 'Custom aircraft'}</strong>
        {onEdit && (
          <button className="shrink-0 font-medium underline" onClick={onEdit}>
            {check.configured ? 'Edit limits' : 'Choose aircraft'}
          </button>
        )}
      </div>
      {conflict ? (
        <InlineAlert tone="error">Minimum temperature exceeds the maximum. Check pilot limits.</InlineAlert>
      ) : check.configured ? (
        <>
          <p>
            {fields
              .flatMap(([key, label]) =>
                limits[key] === null
                  ? []
                  : [label.split(' · ')[0] + ' ' + limits[key] + ' ' + (label.split(' · ')[1] ?? '')],
              )
              .join(' · ')}
          </p>
          {check.matches ? (
            <p className="font-medium">Selected weather readings meet the set limits.</p>
          ) : (
            <InlineAlert tone="warning">
              {check.exceeded.length > 0 && <p>Outside limits · {check.exceeded.join(', ')}</p>}
              {check.unknown.length > 0 && <p>Missing readings · {check.unknown.join(', ')}</p>}
            </InlineAlert>
          )}
          <p className="text-muted-foreground">Upcoming hourly samples within limits · PT</p>
          <div className="flex flex-wrap gap-1">
            {runs.length
              ? runs.map((run) => (
                  <button
                    key={run.first}
                    className="rounded bg-muted px-2 py-1 font-medium hover:underline"
                    onClick={() => onHour(start + run.first)}
                  >
                    {clock(times[run.first])}
                    {run.last > run.first ? ' – ' + clock(times[run.last]) : ''}
                  </button>
                ))
              : 'No confirmed matches for the rest of this day.'}
          </div>
          <p className="text-muted-foreground">
            Checks only listed limits. Wind uses 10 m speed and gusts
            {height === 20 ? ' plus estimated 20 m speed' : height !== 10 ? ' plus ' + height + ' m speed' : ''}.
            Conditions can change between samples. Check airspace separately.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">Choose a model or enter your own weather limits to find matching hours.</p>
      )}
    </div>
  )
}

const items = [
  'Review current airspace, flight permissions and site access',
  'Check current NOTAMs, wildfires and temporary restrictions',
  'Check local weather, wind aloft and visibility',
  'Plan takeoff, return, alternates and separation from people',
  'Check propellers, airframe, payload and fasteners',
  'Verify battery health, temperature, charge and return reserve',
  'Test controller link and failsafe settings',
  'Check sensors, compass and GNSS fix on the aircraft',
  'Confirm home point, return height and obstacles',
  'Check camera, storage and privacy',
]
export function Checklist({ label, site, stamp }: { label: string; site: Site; stamp?: number }) {
  const [copied, setCopied] = useState<boolean>()
  const coordinates = site.lat.toFixed(5) + ', ' + site.lng.toFixed(5)
  const utc = stamp !== undefined ? new Date(stamp * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : null
  async function copyPin() {
    try {
      await navigator.clipboard.writeText(coordinates)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const [done, setDone] = useState<string[]>([])
  return (
    <SidebarSection
      title="Preflight checklist"
      icon={ClipboardCheck}
      className="space-y-2"
      actions={
        <button className="text-xs underline" onClick={() => setDone([])}>
          Reset
        </button>
      }
    >
      <p className="text-xs font-medium">
        {done.length} of {items.length} checked · {label}
      </p>
      <p className="text-xs text-muted-foreground">
        Resets with the pin, model, time, wind height or limits. Follow your aircraft manual and applicable rules.
      </p>
      <div className="space-y-1.5 rounded-lg border p-3 text-xs leading-5">
        <strong>Official checks · manual</strong>
        <div className="flex flex-wrap justify-between gap-1">
          <span className="select-all tabular-nums">{coordinates}</span>
          <button onClick={copyPin} className="underline">
            {copied ? 'Copied' : 'Copy pin'}
          </button>
        </div>
        {copied === false && <p>Select the coordinates to copy manually.</p>}
        {utc && <p>Selected hour · {utc}</p>}
        <p>Review the full flight area and time. PGMaps does not retrieve notices or request authorization.</p>
        <div className="flex flex-wrap gap-x-3 font-medium underline">
          <a href="https://portal.navdrone.ca/" target="_blank" rel="noreferrer">
            NAV Drone
          </a>
          <a href="https://spaces.navcanada.ca/workspace/notam" target="_blank" rel="noreferrer">
            NOTAM map
          </a>
          <a href="https://plan.navcanada.ca/wxrecall/" target="_blank" rel="noreferrer">
            CFPS briefing
          </a>
        </div>
      </div>
      {items.map((item) => (
        <label key={item} className="flex cursor-pointer items-start gap-2 border-t py-2 text-sm">
          <input
            className="mt-1 size-4 shrink-0"
            type="checkbox"
            checked={done.includes(item)}
            onChange={(e) => setDone(e.target.checked ? [...done, item] : done.filter((v) => v !== item))}
          />
          {item}
        </label>
      ))}
    </SidebarSection>
  )
}
