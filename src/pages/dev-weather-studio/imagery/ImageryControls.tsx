import { useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import {
  CloudLightning,
  Zap,
  CloudFog,
  CloudRain,
  Clock3,
  Focus,
  Radar,
  RefreshCw,
  Satellite,
  ScanLine,
  Wind,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, LegendItem } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { HMS_DENSITY_COLORS } from '@/maps/aqmap/lib/smokeLayers'
import { imageryCredit, IMAGERY_LAYERS, type ImageryId, type ImageryLayer, type ImagerySelection } from './catalogue'
import { frameStamp, staleMessage } from './frames'
import type { ImageryStatuses } from './useImagery'
import { CellReadout } from './CellReadout'

interface Props {
  map?: MapLibreMap | null
  selection: ImagerySelection
  onChange: (selection: ImagerySelection) => void
  statuses: ImageryStatuses
  onRefresh: () => void
  clock: ImageryId | null
  onClockChange: (id: ImageryId | null) => void
}

const quick = [
  ['goes', 'GOES-West IR', Satellite],
  ['imerg', 'IMERG rain', CloudRain],
  ['radar', 'Canada radar', Radar],
  ['nexrad', 'US NEXRAD', ScanLine],
  ['convective-cells', 'Meteosat cells', CloudLightning],
  ['strike-density', 'Lightning', Zap],
  ['smoke', 'Smoke', CloudFog],
  ['pm25', 'Surface PM2.5', Wind],
] as const

const groups = Array.from(new Set(IMAGERY_LAYERS.map((layer) => layer.group)))

export function ImageryLegend({ layer }: { layer: ImageryLayer }) {
  const [failed, setFailed] = useState(false)
  if (layer.id === 'smoke') {
    return (
      <div className="flex justify-between gap-2">
        {['Light', 'Medium', 'Heavy'].map((density) => (
          <LegendItem key={density} color={HMS_DENSITY_COLORS[density]} label={density} swatchShape="square" />
        ))}
      </div>
    )
  }
  if (!layer.legendUrl) return null
  return failed ? (
    <ExternalLink href={layer.legendUrl}>Open provider legend</ExternalLink>
  ) : (
    <ExternalLink
      href={layer.legendUrl}
      hideIcon
      className="block"
      aria-label={`Open ${layer.label} legend at full size`}
    >
      <img
        src={layer.legendUrl}
        loading="lazy"
        alt={`${layer.label} scale ${layer.unit}`}
        className={`${layer.id === 'aerosol-type' ? 'max-h-64' : 'max-h-36'} w-full rounded bg-white object-contain p-1`}
        onError={() => setFailed(true)}
      />
    </ExternalLink>
  )
}

export function ImageryControls({ map, selection, onChange, statuses, onRefresh, clock, onClockChange }: Props) {
  const selected = (Object.keys(selection) as ImageryId[])
    .reverse()
    .flatMap((id) => IMAGERY_LAYERS.filter((layer) => layer.id === id && selection[id] !== undefined))
  function toggle(id: ImageryId) {
    const next = { ...selection }
    const layer = IMAGERY_LAYERS.find((item) => item.id === id)
    if (!layer) return
    if (selection[id] === undefined) next[id] = layer.defaultOpacity
    else delete next[id]
    // StudioPanels handles clock handoff across imagery, replays and forecasts.
    // A second clock change here would also switch on an unrelated forecast.
    onChange(next)
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        {quick.map(([id, label, icon]) => (
          <ToggleRow
            key={id}
            layout="tile"
            label={label}
            tone="cyan"
            className="gap-1.5 px-1"
            icon={icon}
            active={selection[id] !== undefined}
            onClick={() => toggle(id)}
          />
        ))}
      </div>
      <SelectField
        label="Add a layer"
        value=""
        onChange={(event) => toggle(event.target.value as ImageryId)}
        className="w-full min-w-0 rounded-md border border-border bg-[var(--ws-raised)] px-2 py-2 text-foreground"
      >
        <option value="" disabled>
          Browse all {IMAGERY_LAYERS.length} layers…
        </option>
        {groups.map((group) => (
          <optgroup key={group} label={group}>
            {IMAGERY_LAYERS.filter((layer) => layer.group === group).map(({ id, label, unit }) => (
              <option key={id} value={id} disabled={selection[id] !== undefined}>
                {label}
                {unit && ` (${unit})`}
              </option>
            ))}
          </optgroup>
        ))}
      </SelectField>
      {!selected.length ? (
        <p className="text-[11px] leading-4 text-[var(--ws-dim)]">
          Add layers to compare available frames at the same time. Select a layer’s clock to use its timeline.
        </p>
      ) : (
        <div className="flex items-center justify-between">
          <span className="font-semibold">Active layers · {selected.length}</span>
          <TextButton onClick={onRefresh}>
            <RefreshCw size={12} aria-hidden />
            Refresh
          </TextButton>
        </div>
      )}
      {selected.map((layer) => {
        const { id, label, provider, sourceUrl, description, source } = layer
        const active = clock === id
        const status = statuses[id]
        const displayed = status?.shown ?? (status?.state === 'error' ? undefined : status)
        const replacing = status?.shown && status.state === 'loading'
        const notice = replacing ? (status.stale ? staleMessage(layer) : '') : status?.message
        const percent = Math.round(selection[id]! * 100)
        const daily = source.service === 'gibs' && source.daily
        return (
          <section key={id} aria-label={`${provider} ${label}`} className="space-y-2 border-t border-border pt-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="font-semibold">{label}</h4>
                <ExternalLink className="text-[11px]" href={sourceUrl}>
                  {provider}
                </ExternalLink>
                {provider === 'EUMETSAT' && displayed?.time != null && (
                  <ExternalLink
                    className="ml-2 text-[11px]"
                    href="https://creativecommons.org/licenses/by/4.0/"
                    hideIcon
                  >
                    {new Date(displayed.time).getUTCFullYear()} · CC BY 4.0
                  </ExternalLink>
                )}
              </div>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="shrink-0 text-muted-foreground"
                aria-label={`Remove ${provider} ${label}`}
                onClick={() => toggle(id)}
              >
                <X aria-hidden />
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <TextButton
                tone={active ? 'accent' : 'muted'}
                aria-pressed={active}
                onClick={() => onClockChange(active ? null : id)}
                aria-label={`Use ${provider} ${label} timeline`}
              >
                <Clock3 size={13} aria-hidden />
                {active ? 'Timeline' : 'Use timeline'}
              </TextButton>
              {displayed?.time != null && (
                <time
                  className="inline-flex items-center gap-1 text-[11px] tabular-nums"
                  dateTime={new Date(displayed.time).toISOString()}
                >
                  {replacing && (
                    <RefreshCw
                      size={11}
                      className="text-[var(--ws-accent)] motion-safe:animate-spin"
                      aria-label={status.message}
                    />
                  )}
                  {frameStamp(displayed.time, daily)}
                </time>
              )}
            </div>
            {displayed?.run != null && (
              <p className="text-[11px] text-[var(--ws-dim)]">Model run · {frameStamp(displayed.run)}</p>
            )}
            {displayed?.time != null && status?.passAgeDays != null && (
              <div className="text-[11px] leading-4 text-[var(--ws-dim)]">
                <p>
                  Pass ·{' '}
                  {status.passAgeDays === 0
                    ? 'Today'
                    : status.passAgeDays === 1
                      ? '1 day ago'
                      : `${status.passAgeDays} days ago`}{' '}
                  · 30 m · Tiles to zoom {layer.maxZoom}
                </p>
                <p>{imageryCredit(layer, displayed.time)}</p>
              </div>
            )}
            {status && notice && (
              <InlineAlert
                className="px-2 py-1 text-[11px] leading-4"
                loading={status.state === 'loading' && !status.shown}
                tone={
                  status.state === 'error'
                    ? 'error'
                    : status.stale || status.state === 'unavailable'
                      ? 'warning'
                      : 'info'
                }
              >
                {notice}
              </InlineAlert>
            )}
            {map && layer.bounds && (
              <TextButton
                onClick={() => map.fitBounds(layer.bounds!, { padding: 42, duration: 550, pitch: 0, bearing: 0 })}
              >
                <Focus size={13} aria-hidden /> Show coverage
              </TextButton>
            )}
            <NumericRangeField
              label="Opacity"
              aria-label={`${provider} ${label} opacity`}
              value={percent}
              display={`${percent}%`}
              className="space-y-0.5 text-[11px] text-[var(--ws-dim)]"
              inputClassName="accent-[var(--ws-accent)]"
              onChange={(value) => onChange({ ...selection, [id]: value / 100 })}
            />
            <p className="text-[11px] leading-4 text-[var(--ws-dim)]">{description}</p>
            <ImageryLegend layer={layer} />
            {map && status?.cells && <CellReadout map={map} cells={status.cells} key={displayed?.time} />}
          </section>
        )
      })}
    </div>
  )
}
