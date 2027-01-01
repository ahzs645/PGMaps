import { useState } from 'react'
import { SelectField } from '@/components/ui/form-field'
import { SelectedItemCard } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Reading } from './princeGeorge'
import type { TrafficRecord } from './data'

function DailyAverages({ readings, year }: { readings: Reading[]; year?: number }) {
  const [hover, setHover] = useState<Reading>()
  const current = hover ?? readings.find((r) => r[0] === year) ?? readings[readings.length - 1]
  const max = Math.max(...readings.flatMap(([, annual, summer]) => [annual, summer ?? 0]))
  return (
    <div className="mt-3 tabular-nums">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1 text-muted-foreground">
            <span className="size-2 rounded-full bg-indigo-600 dark:bg-indigo-400" /> Annual
          </div>
          <strong className="text-xl tracking-tight">{formatNumber(current[1])}</strong>
        </div>
        <div>
          <div className="flex items-center gap-1 text-muted-foreground">
            <span className="size-2 rounded-full bg-amber-500" /> Summer
          </div>
          <strong className="text-xl tracking-tight">{current[2] == null ? '—' : formatNumber(current[2])}</strong>
        </div>
        <div className="text-right text-muted-foreground">
          <strong className="text-sm text-foreground">{current[0]}</strong>
          <br />
          vehicles/day
        </div>
      </div>
      {readings.length > 1 && (
        <div
          className="mt-2 flex gap-1 overflow-x-auto"
          role="group"
          aria-label="Reported annual and summer traffic by year"
          onMouseLeave={() => setHover(undefined)}
        >
          {readings.map((r) => (
            <button
              type="button"
              key={r[0]}
              className={cn(
                'flex-1 rounded p-1 text-center text-[10px] text-muted-foreground',
                current[0] === r[0] && 'bg-muted font-semibold text-foreground',
              )}
              aria-label={`${r[0]}, annual ${formatNumber(r[1])}, summer ${r[2] == null ? 'unavailable' : formatNumber(r[2])} vehicles per day`}
              onMouseEnter={() => setHover(r)}
              onFocus={() => setHover(r)}
              onClick={() => setHover(r)}
              onBlur={() => setHover(undefined)}
            >
              <span className="mb-1 flex h-14 items-end justify-center gap-0.5 border-b">
                <span
                  className="w-2 rounded-t-sm bg-indigo-600 dark:bg-indigo-400"
                  style={{ height: (r[1] / max) * 100 + '%' }}
                />
                <span className="w-2 rounded-t-sm bg-amber-500" style={{ height: ((r[2] ?? 0) / max) * 100 + '%' }} />
              </span>
              {r[0]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function TrafficDetail({
  row,
  related,
  onChange,
  onClear,
}: {
  row: TrafficRecord
  related: TrafficRecord[]
  onChange: (id: string) => void
  onClear: () => void
}) {
  return (
    <SelectedItemCard
      className="rounded-xl bg-background"
      onClear={onClear}
      eyebrow={row.category ?? (row.readings ? `${row.title} · Segment ${row.id}` : undefined)}
      title={<span className="text-sm">{row.readings ? row.detail : row.title}</span>}
      subtitle={row.readings ? undefined : row.detail}
    >
      {related.length > 1 && (
        <SelectField
          className="w-full rounded-md border bg-background p-1.5 text-xs"
          fieldClassName="mt-3"
          label={`${related.length} records at this location`}
          value={row.id}
          onChange={(e) => onChange(e.target.value)}
        >
          {related.map((other) => (
            <option key={other.id} value={other.id}>
              {other.category?.includes('Report') ? other.category : other.detail}
            </option>
          ))}
        </SelectField>
      )}
      {row.readings && <DailyAverages key={row.id + '-' + row.year} readings={row.readings} year={row.year} />}
      {!row.readings && row.volume != null && (
        <div className="mt-2">
          <strong className="text-lg">{formatNumber(row.volume)}</strong> vehicles/day · {row.year ?? 'Year unknown'}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {row.url ? <ExternalLink href={row.url}>{row.link}</ExternalLink> : <span>No report ID supplied</span>}
        {row.stationUrl && <ExternalLink href={row.stationUrl}>{row.station} PDF</ExternalLink>}
        {row.station && (
          <ExternalLink href={'https://tradas.th.gov.bc.ca/tradas.asp?loc=' + encodeURIComponent(row.station)}>
            Detailed counts (TRADAS)
          </ExternalLink>
        )}
      </div>
    </SelectedItemCard>
  )
}
