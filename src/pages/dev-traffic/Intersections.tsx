import { useStudyTable } from './studyTable'
import { useMemo, useState } from 'react'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import { query } from './database'
import { directions, intervals, maneuvers, movements, span, studies, type Turn } from './model'
import { Frame, StudyMap, StudySelect, type AnalysisProps } from './Frame'

const angles = { N: 0, S: 180, E: 90, W: 270 }
const names = { N: 'North', S: 'South', E: 'East', W: 'West' }
const arrows = {
  turn_left: { label: 'Left', color: '#ca6512', path: 'M119 31 V107 Q119 161 173 161 H232' },
  through: { label: 'Through', color: '#3064cf', path: 'M99 31 V232' },
  turn_right: { label: 'Right', color: '#078578', path: 'M79 31 V50 Q79 79 50 79 H48' },
}
function TurnDiagram({ rows }: { rows: ReturnType<typeof movements> }) {
  const [focus, setFocus] = useState<Turn['approach']>()
  const max = Math.max(1, ...rows.flatMap((r) => maneuvers.map((k) => r[k])))
  return (
    <section>
      <div className="rounded-xl border bg-muted/30 px-2 py-1">
        <svg
          viewBox="0 0 280 280"
          role="img"
          aria-label="Turning movements by approach. Wider arrows indicate more vehicles."
          className="mx-auto w-full max-w-[265px]"
        >
          <path d="M62 25 H218 V62 H255 V218 H218 V255 H62 V218 H25 V62 H62Z" className="fill-background" />
          {directions.map((d) => (
            <g key={d} transform={'rotate(' + angles[d] + ' 140 140)'}>
              <path d="M140 25V68" stroke="currentColor" opacity=".3" strokeWidth="2" strokeDasharray="6 3" />
              <text
                x={140}
                y={17}
                transform={'rotate(' + -angles[d] + ' 140 12)'}
                textAnchor="middle"
                fill="currentColor"
                fontWeight="600"
                fontSize="14"
              >
                {d}
              </text>
            </g>
          ))}
          <defs>
            {maneuvers.map((k) => (
              <marker
                id={'head-' + k}
                key={k}
                viewBox="0 0 10 10"
                refX={1}
                refY={5}
                markerUnits="userSpaceOnUse"
                markerWidth={19}
                markerHeight={19}
                orient="auto"
              >
                <path d="M0 0 L10 5 L0 10Z" fill={arrows[k].color} />
              </marker>
            ))}
          </defs>
          {rows.map((r) => (
            <g
              key={r.approach}
              transform={'rotate(' + angles[r.approach] + ' 140 140)'}
              opacity={focus && focus !== r.approach ? 0.09 : 0.9}
            >
              {maneuvers.map((k) =>
                r[k] > 0 ? (
                  <path
                    key={k}
                    d={arrows[k].path}
                    fill="none"
                    stroke={arrows[k].color}
                    strokeLinecap="butt"
                    strokeWidth={1.4 + 11 * Math.sqrt(r[k] / max)}
                    markerEnd={'url(#head-' + k + ')'}
                  >
                    <title>
                      {names[r.approach]} approach · {arrows[k].label} · {formatNumber(r[k])}
                    </title>
                  </path>
                ) : null,
              )}
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-3 grid grid-cols-4 items-center text-right text-xs">
        <span className="text-left text-muted-foreground">From</span>
        {maneuvers.map((k) => (
          <span key={k} className="inline-flex items-center justify-end gap-1">
            <span className="size-2 rounded-full" style={{ background: arrows[k].color }} />
            {arrows[k].label}
          </span>
        ))}
        {rows.map((r) => (
          <button
            key={r.approach}
            type="button"
            aria-pressed={focus === r.approach}
            onClick={() => setFocus(focus === r.approach ? undefined : r.approach)}
            className="col-span-4 grid grid-cols-4 border-b py-2.5 text-right hover:bg-muted aria-pressed:bg-indigo-100 dark:aria-pressed:bg-indigo-950"
          >
            <span className="text-left font-medium">{names[r.approach]}</span>
            {maneuvers.map((k) => (
              <span key={k}>{formatNumber(r[k])}</span>
            ))}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Choose an approach to isolate its arrows. Width scales to the largest movement in this interval.
      </p>
    </section>
  )
}
export function Intersections(props: AnalysisProps) {
  const { db } = props
  const items = useMemo(() => studies(db), [db])
  const [id, setId] = useState('912')
  const [duration, setDuration] = useState(60)
  const [start, setStart] = useState<number>()
  const study = items.find((s) => s.id === id)!
  const rows = useMemo(() => query<Turn>(db, 'SELECT * FROM turns WHERE study=? ORDER BY minute', [id]), [db, id])
  const hours = intervals(rows, 60)
  const window = hours.length ? duration : 15
  const options = window === 60 ? hours : intervals(rows, 15)
  const busiest = options.reduce((a, b) => (a.vehicles >= b.vehicles ? a : b))
  const current = options.find((r) => r.start === start) ?? busiest
  const totals = movements(rows, current.start, window)
  function choose(id: string) {
    setId(id)
    setStart(undefined)
  }
  const value = formatNumber(current.vehicles) + ' vehicles'
  const caption = span(current.start, window) + ' · ' + study.day.slice(0, 4)
  const table = useStudyTable(items, id, choose)
  return (
    <Frame
      {...props}
      table={table}
      center={[study.lon, study.lat]}
      zoom={13.2}
      peek={study.title}
      subtitle={value + ' · ' + caption}
      mapContent={<StudyMap items={items} study={study} choose={choose} value={value} caption={caption} />}
    >
      <StudySelect items={items} study={study} choose={choose} />
      <div className="flex items-center gap-2">
        <SegmentedControl
          label="Count interval"
          value={String(window)}
          options={[
            { value: '60', label: '1 hour', disabled: !hours.length },
            { value: '15', label: '15 min' },
          ]}
          onChange={(v) => {
            setDuration(+v)
            setStart(undefined)
          }}
        />
        <StyledSelect
          className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
          aria-label="Start time"
          value={current.start}
          onChange={(e) => setStart(+e.target.value)}
        >
          {options.map((o) => (
            <option key={o.start} value={o.start}>
              {span(o.start, window)}
              {o === busiest ? ' · Peak' : ''}
            </option>
          ))}
        </StyledSelect>
      </div>
      <div>
        <h3 className="font-semibold">{study.title}</h3>
        <p className="text-xs text-muted-foreground">
          {study.day} · {study.source === 'BC' ? 'Ministry survey ' + study.id : 'City study · approximate location'}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2">
        <strong className="text-2xl tracking-tight" aria-live="polite">
          {value}
        </strong>
        <button
          type="button"
          className="text-xs text-indigo-700 hover:underline dark:text-indigo-300"
          onClick={() => setStart(busiest.start)}
        >
          {current === busiest ? 'Observed peak' : 'Go to peak'}
        </button>
      </div>
      <TurnDiagram key={id} rows={totals} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Surveyed intervals only. An hour requires four consecutive counts. Arrows follow the approach labels on the
        survey sheet.
      </p>
      <ExternalLink href={study.url}>
        {study.source === 'BC' ? 'Survey workbook (ZIP)' : 'City count sheet (PDF)'}
      </ExternalLink>
    </Frame>
  )
}
