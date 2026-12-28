import { useStudyTable } from './studyTable'
import { useMemo, useState } from 'react'
import { Bike, Footprints } from 'lucide-react'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import { inPG } from './data'
import { span } from './model'
import { Frame, StudyMap, StudySelect, type AnalysisProps } from './Frame'
import { activeRows, activeStudies, byApproach, observedWindows, type Mode } from './active'

const sides = { N: 'North', S: 'South', E: 'East', W: 'West' }
const positions = { N: [165, 27], S: [165, 187], E: [269, 107], W: [61, 107] }

function CrossingDiagram({ counts, walking }: { counts: ReturnType<typeof byApproach>; walking: boolean }) {
  const max = Math.max(1, ...counts.map((r) => r.count))
  const colour = walking ? '#0e8279' : '#5740b4'
  return (
    <figure className="rounded-xl border bg-muted/30 px-3 py-2">
      <svg
        className="mx-auto w-full max-w-[330px]"
        viewBox="0 0 330 214"
        role="img"
        aria-label={counts.map((r) => sides[r.approach] + ' ' + r.count).join(', ')}
      >
        <path d="M134 0h62v76h134v62H196v76h-62v-76H0V76h134z" className="fill-muted stroke-border" />
        <path d="M165 0v76m0 62v76M0 107h134m62 0h134" strokeDasharray="5 5" className="stroke-muted-foreground/50" />
        {counts.map(({ approach, count }) => {
          const [x, y] = positions[approach]
          const angle = { N: 0, E: 90, S: 180, W: 270 }[approach]
          return (
            <g key={approach}>
              <g transform={`rotate(${angle} 165 107)`}>
                {walking ? (
                  <path
                    d="M138 65H192"
                    stroke={colour}
                    strokeDasharray="4 3"
                    strokeWidth={4 + (13 * count) / max}
                    opacity={count ? 1 : 0.18}
                  />
                ) : (
                  <path
                    d="M165 46V73m-8-9 8 9 8-9"
                    fill="none"
                    stroke={colour}
                    strokeWidth={2 + (7 * count) / max}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={count ? 1 : 0.18}
                  />
                )}
              </g>
              <rect x={x - 42} y={y - 21} width={84} height={42} rx={10} className="fill-background stroke-border" />
              <text x={x} y={y - 5} className="fill-muted-foreground text-[11px]" textAnchor="middle">
                {sides[approach]}
              </text>
              <text x={x} y={y + 14} className="fill-foreground text-base font-semibold" textAnchor="middle">
                {formatNumber(count)}
              </text>
            </g>
          )
        })}
        {walking ? <Footprints x={153} y={95} color={colour} /> : <Bike x={153} y={95} color={colour} />}
      </svg>
      <figcaption className="text-xs text-muted-foreground">
        {walking
          ? 'Crossings by intersection leg. North means crossing the north leg in either direction.'
          : 'Bicycle movements by entry side, including left, through and right turns.'}
      </figcaption>
    </figure>
  )
}

export function ActiveTravel(props: AnalysisProps) {
  const { db } = props
  const [mode, setMode] = useState<Mode>('walk')
  const [area, setArea] = useState<'pg' | 'bc'>('pg')
  const [id, setId] = useState('912')
  const [duration, setDuration] = useState(0)
  const [start, setStart] = useState<number>()
  const walking = mode === 'walk'
  const items = useMemo(
    () => activeStudies(db, mode).filter((s) => area === 'bc' || inPG([s.lon, s.lat])),
    [db, mode, area],
  )
  const study = items.find((s) => s.id === id) ?? items.find((s) => s.id === (walking ? '912' : '933')) ?? items[0]
  const rows = useMemo(() => activeRows(db, mode, study.id), [db, mode, study.id])
  const hours = observedWindows(rows, 60)
  const minutes = duration === 60 && !hours.length ? 15 : duration
  const options = minutes === 60 ? hours : observedWindows(rows, 15)
  const peak = options.reduce((a, b) => (a.count >= b.count ? a : b))
  const current = options.find((t) => t.start === start) ?? peak
  const counts = byApproach(rows, current.start, minutes)
  const value = formatNumber(minutes ? current.count : study.count) + (walking ? ' crossings' : ' bicycle movements')
  const caption = (minutes ? span(current.start, minutes) : study.periods / 4 + ' h observed') + ' · ' + study.day
  function choose(next: string) {
    setId(next)
    setStart(undefined)
  }
  const table = useStudyTable(items, study.id, choose, walking ? 'Survey crossings' : 'Survey bicycle movements')
  return (
    <Frame
      {...props}
      center={[study.lon, study.lat]}
      zoom={13}
      peek={value}
      subtitle={caption}
      table={table}
      mapContent={<StudyMap items={items} study={study} choose={choose} value={value} caption={caption} />}
    >
      <SegmentedControl<Mode>
        fullWidth
        label="Travel mode"
        value={mode}
        options={[
          { value: 'walk', label: 'Walking', icon: Footprints },
          { value: 'cycle', label: 'Cycling', icon: Bike },
        ]}
        onChange={(m) => {
          setMode(m)
          choose(study.id)
        }}
      />
      <SegmentedControl<'pg' | 'bc'>
        fullWidth
        label="Survey area"
        value={area}
        options={[
          { value: 'pg', label: 'Prince George' },
          { value: 'bc', label: 'All B.C.' },
        ]}
        onChange={(v) => {
          setArea(v)
          choose(study.id)
        }}
      />
      <StudySelect items={items} study={study} choose={choose} />
      <div className="space-y-1">
        <h3 className="font-semibold">{study.title}</h3>
        <p className="text-xs text-muted-foreground">
          {study.day} · {study.source === 'BC' ? 'Ministry survey ' + study.id : 'City study · approximate location'} ·{' '}
          {items.length} surveys
        </p>
      </div>
      <SegmentedControl
        fullWidth
        label="Observation window"
        value={String(minutes)}
        onChange={(v) => {
          setDuration(Number(v))
          setStart(undefined)
        }}
        options={[
          { value: '0', label: 'Full survey' },
          { value: '60', label: '1 hour', disabled: !hours.length },
          { value: '15', label: '15 min' },
        ]}
      />
      {minutes > 0 && (
        <StyledSelect
          aria-label="Observation time"
          value={current.start}
          onChange={(e) => setStart(Number(e.target.value))}
        >
          {options.map((o) => (
            <option key={o.start} value={o.start}>
              {span(o.start, minutes)} · {o.count}
              {o === peak ? ' · Peak' : ''}
            </option>
          ))}
        </StyledSelect>
      )}
      <div className="space-y-1" aria-live="polite">
        <strong className="text-2xl tracking-tight">{value}</strong>
        <div className="text-xs text-muted-foreground">
          {study.periods} quarter-hour periods recorded
          {hours.length ? ' · Busiest hour ' + span(hours.reduce((a, b) => (a.count >= b.count ? a : b)).start) : ''}
        </div>
      </div>
      <CrossingDiagram counts={counts} walking={walking} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Counts cover observed periods only. A person can be counted more than once. Gaps between shifts are excluded.
      </p>
      <ExternalLink href={study.url}>
        {study.source === 'BC' ? 'Survey workbook (ZIP)' : 'City count sheet (PDF)'}
      </ExternalLink>
    </Frame>
  )
}
