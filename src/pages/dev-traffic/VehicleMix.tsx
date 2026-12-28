import { useState, useMemo } from 'react'
import { NativeSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import { Frame, Pin, StudyMap, StudySelect, type AnalysisProps } from './Frame'
import { query, sourceUrl } from './database'
import { studies, years } from './model'
import { stationPoint } from './RushHour'

type Band = { band: string; vehicles: number; percent: number }
type Metric = 'speed' | 'length' | 'classes'
function Histogram({ bands }: { bands: Band[] }) {
  const max = Math.max(1, ...bands.map((b) => b.percent))
  return (
    <div className="space-y-2 text-xs">
      <div className="flex justify-between text-muted-foreground">
        <span>Share by group</span>
        <span>Vehicles · %</span>
      </div>
      {bands.map((b) => (
        <div key={b.band}>
          <div className="mb-1 flex justify-between gap-2">
            <span>{b.band}</span>
            <span className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
              <span className="text-muted-foreground">{formatNumber(b.vehicles)}</span>
              <strong className="w-14 text-right">{b.percent.toFixed(2)}%</strong>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
              style={{ width: (b.percent / max) * 100 + '%' }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}
export function VehicleMix(props: AnalysisProps) {
  const { db } = props
  const [metric, setMetric] = useState<Metric>('speed')
  const [year, setYear] = useState(2025)
  const [channel, setChannel] = useState('Road')
  const [id, setId] = useState('912')
  const items = useMemo(() => studies(db, true), [db])
  const study = items.find((s) => s.id === id)!
  const classes = metric === 'classes'
  const position = useMemo(() => stationPoint(db), [db])
  const bands = useMemo(() => {
    if (!classes)
      return query<Band>(
        db,
        'SELECT band,vehicles,percent FROM distribution WHERE year=? AND metric=? AND channel=? ORDER BY ordinal',
        [year, metric, channel],
      )
    const rows = query<Pick<Band, 'band' | 'vehicles'>>(
      db,
      'SELECT category AS band,sum(vehicles) AS vehicles FROM vehicle_classes WHERE study=? GROUP BY category ORDER BY vehicles DESC',
      [id],
    )
    const total = rows.reduce((n, r) => n + r.vehicles, 0)
    return rows.map((r) => ({ ...r, percent: (r.vehicles / total) * 100 }))
  }, [classes, db, id, channel, metric, year])
  const classHours = classes
    ? query<{ n: number }>(db, 'SELECT count(distinct minute)*0.25 n FROM vehicle_classes WHERE study=?', [id])[0].n
    : 0
  const avg = query<{ value: number }>(
    db,
    "SELECT value FROM speed_summary WHERE year=? AND channel=? AND statistic='Average'",
    [year, channel],
  )[0].value
  const summary = classes
    ? formatNumber(bands.reduce((n, b) => n + b.vehicles, 0)) + ' vehicles'
    : metric === 'speed'
      ? avg + ' km/h'
      : bands[0].percent.toFixed(1) + '% up to 6 m'
  const caption = classes
    ? study.day + ' · ' + classHours + ' h'
    : year + (metric === 'speed' ? ' · Mean speed' : ' · Vehicle length')
  const src = classes ? study.url : sourceUrl(db, (metric === 'speed' ? 'AS01' : 'AL01') + '-' + year + '-0')
  return (
    <Frame
      {...props}
      center={classes ? [study.lon, study.lat] : position}
      zoom={classes ? 13 : 14}
      peek={summary}
      subtitle={caption}
      mapContent={
        classes ? (
          <StudyMap items={items} study={study} choose={setId} value={summary} caption={caption} />
        ) : (
          <Pin position={position} value={summary} caption={caption} />
        )
      }
    >
      <SegmentedControl<Metric>
        fullWidth
        label="Vehicle measure"
        value={metric}
        onChange={setMetric}
        options={[
          { value: 'speed', label: 'Speed' },
          { value: 'length', label: 'Length' },
          { value: 'classes', label: 'Truck classes' },
        ]}
      />
      {classes ? (
        <StudySelect items={items} study={study} choose={setId} />
      ) : (
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
          <NativeSelect aria-label="Distribution year" value={year} onChange={(e) => setYear(+e.target.value)}>
            {years(db).map((y) => (
              <option key={y.year}>{y.year}</option>
            ))}
          </NativeSelect>
          <NativeSelect aria-label="Direction or lane" value={channel} onChange={(e) => setChannel(e.target.value)}>
            {query<{ channel: string }>(db, 'SELECT DISTINCT channel FROM distribution WHERE year=? AND metric=?', [
              year,
              metric,
            ]).map(({ channel: c }) => (
              <option key={c} value={c}>
                {c === 'Road' ? 'Both directions' : c === 'N' ? 'Northbound' : c === 'S' ? 'Southbound' : c}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div>
        <h3 className="font-semibold">{classes ? study.title : 'Hwy 97 north of Hwy 16'}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {classes
            ? study.day + ' · ' + classHours + ' observed hours'
            : year + ' · P-42-1NS · ' + (metric === 'speed' ? 'Speed (km/h)' : 'Length (m)')}
        </p>
        <div className="mt-3 text-2xl font-bold tracking-tight">
          {summary}
          {metric === 'speed' && <span className="text-sm font-normal text-muted-foreground"> mean speed</span>}
        </div>
      </div>
      <Histogram bands={bands} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {classes
          ? 'Classes come from the survey workbook. Sites and time windows differ. Mixed categories retain their original grouping.'
          : 'Annual report distribution. Counts and shares are rounded separately. Length alone does not identify trucks.'}
      </p>
      {src && (
        <ExternalLink href={src}>
          {classes ? 'Classification workbook (ZIP)' : 'Ministry distribution (CSV)'}
        </ExternalLink>
      )}
    </Frame>
  )
}
