import { memo, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { AQHI_CSV, loadAqhi, nearestArea, type AqhiArea, type AqhiReading } from './aqhi'
import { BC_LICENSE, isStale, utc, type AirStation } from './stations'

// BC's published area AQHI colours, indexed by score rather than PM2.5 concentration.
const colours = [
  '#00ccff',
  '#0099cc',
  '#006699',
  '#ffff00',
  '#ffcc00',
  '#ff9933',
  '#ff6666',
  '#ff0000',
  '#cc0000',
  '#990000',
  '#660000',
]

function indexValue({ display, risk }: AqhiReading) {
  if (!display) return 'No reading'
  const level = display === '10+' ? 11 : Math.round(Number(display))
  return (
    <span className="tabular-nums">
      <span
        aria-hidden="true"
        className="mr-1.5 inline-block size-2 rounded-full ring-1 ring-white/20"
        style={{ backgroundColor: colours[Math.min(11, Math.max(1, level)) - 1] }}
      />
      {display}
      {risk && ' · ' + risk}
    </span>
  )
}

function AreaReadings({ station }: { station?: AirStation }) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ revision: number; areas: AqhiArea[] }>()
  const [choice, setChoice] = useState<{ station?: string; name: string }>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const controller = new AbortController()
    const finish = (areas: AqhiArea[]) => {
      if (!controller.signal.aborted) {
        setNow(Date.now())
        setResult({ revision, areas })
      }
    }
    loadAqhi(controller.signal).then(finish, () => finish([]))
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [revision])

  const areas = result?.revision === revision ? result.areas : undefined
  const nearest = nearestArea(areas ?? [], station)
  const picked = choice && choice.station === station?.id ? areas?.find((area) => area.name === choice.name) : undefined
  const area = picked ?? nearest?.area
  const stale = area && isStale(area.observed, now)
  return (
    <div className="space-y-2">
      {areas === undefined ? (
        <InlineAlert loading>Reading BC area AQHI…</InlineAlert>
      ) : !areas.length ? (
        <InlineAlert tone="warning">BC area AQHI is unavailable.</InlineAlert>
      ) : (
        <SelectField
          label="BC AQHI area"
          hideLabel
          className="ws-select"
          value={picked?.name ?? ''}
          onChange={(event) => setChoice({ station: station?.id, name: event.target.value })}
        >
          <option value="">{nearest ? 'Nearest · ' + nearest.area.name : 'Choose an AQHI area…'}</option>
          {areas.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name}
            </option>
          ))}
        </SelectField>
      )}
      {area && (
        <article className="space-y-1.5" aria-label={area.name + ' area AQHI'}>
          {!picked && nearest && (
            <p className="text-[11px] text-muted-foreground">
              Nearest reporting point · {nearest.km < 0.1 ? 'under 100 m' : nearest.km.toFixed(1) + ' km'} from the
              station
            </p>
          )}
          <p className={stale ? 'text-amber-300' : 'text-muted-foreground'}>
            {stale ? 'Stale or uncertain time' : 'Observed'} · {utc(area.observed)}
          </p>
          <KeyValueRows rows={[{ label: 'Area AQHI', value: indexValue(area.index) }]} />
          {!!area.periods.length && (
            <>
              <p className="pt-1 text-[11px] text-muted-foreground">
                Forecast highs · {stale ? 'relative to the report date' : 'local periods as published'}
              </p>
              <KeyValueRows rows={area.periods.map((period) => ({ label: period.label, value: indexValue(period) }))} />
            </>
          )}
        </article>
      )}
      <p className="text-[11px] leading-4 text-muted-foreground">
        BC reports the Air Quality Health Index for areas. Station dots show hourly PM2.5 in µg/m³.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ExternalLink href={area?.url ?? AQHI_CSV}>BC air quality</ExternalLink>
        <ExternalLink href={BC_LICENSE}>OGL-BC</ExternalLink>
        <TextButton disabled={!areas} onClick={() => setRevision((r) => r + 1)}>
          <RefreshCw size={12} /> Refresh AQHI
        </TextButton>
      </div>
    </div>
  )
}

/** Fetch the independent provincial feed only on demand. A station change
 * suggests a different area without a request or a fabricated area assignment. */
export const AqhiSection = memo(function AqhiSection({ station }: { station?: AirStation }) {
  const [open, setOpen] = useState(false)
  return (
    <CollapsibleSection
      label="Area AQHI and forecasts"
      open={open}
      onOpenChange={setOpen}
      className="rounded-md border"
      contentClassName="px-2 pb-2"
    >
      {open && <AreaReadings station={station} />}
    </CollapsibleSection>
  )
})
