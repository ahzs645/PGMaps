import { memo, useId, useMemo } from 'react'
import { MapSwatch } from '@/components/ui/map-panels'
import { decimal, machineAt, standProjection, type Routes, type TreeCase, type TreeRun, type View } from './replay'

const colours = {
  Marked: '#ffc369',
  Retained: '#7edca5',
  Felled: '#9aafa9',
  Feller: '#f4fffd',
  Skidder: '#63ddf8',
  Landing: '#ff9992',
}
const machines = [
  { id: 'H1', label: 'Feller', colour: colours.Feller },
  { id: 'H2', label: 'Skidder', colour: colours.Skidder },
]

interface StandProps {
  data: TreeCase
  run: TreeRun
  focused: boolean
  seconds: number
  view: View
  routes: Routes
  selected: string
  onSelect: (id: string) => void
  cuts: Map<string, TreeRun['trees'][number]>
}

const StemSymbol = memo(function StemSymbol({
  dot,
  marked,
  down,
  onSelect,
}: {
  dot: ReturnType<typeof standProjection>['stems'][number]
  marked: boolean
  down: boolean
  onSelect: StandProps['onSelect']
}) {
  const { stem, x, y, radius, height } = dot
  const fill = down ? colours.Felled : marked ? colours.Marked : colours.Retained
  return (
    <g transform={`translate(${x},${y})`} onClick={() => onSelect(stem.tree_id)} className="cursor-pointer">
      <title>
        {stem.tree_id} · {decimal(stem.dbh_cm)} cm DBH · {decimal(stem.height_m)} m tall
      </title>
      <circle r={Math.max(5, radius)} fill="transparent" />
      {height === 0 || down ? (
        <circle r={down ? 2.8 : radius} fill={fill} stroke="#103933" strokeWidth="1.2" />
      ) : (
        <g transform={`scale(${radius},${height})`}>
          <ellipse rx="1" ry=".025" fill="#0c302b" opacity=".6" />
          <path d="M0 0V-.42" stroke="#ceba91" strokeWidth=".18" />
          <path
            d="M0-1L-.7-.64-.39-.66-.93-.47-.57-.48-1-.3Q0-.24 1-.3L.57-.48.93-.47.39-.66.7-.64Z"
            stroke="#153d34"
            strokeWidth=".55"
            vectorEffect="non-scaling-stroke"
            fill={fill}
          />
          <path d="M0-1V-.27L1-.3.57-.48.93-.47.39-.66.7-.64Z" fill="#081f19" opacity=".26" />
        </g>
      )}
    </g>
  )
})

export function Stand({ data, run, seconds, view, routes, selected, onSelect, cuts, focused }: StandProps) {
  const { project, stems, scale } = useMemo(() => standProjection(data, view), [data, view])
  const grid = useId()
  const overhead = view === 'overhead'
  const landing = project(run.landing)
  const mark = stems.find(({ stem }) => stem.tree_id === selected)
  // Keep the complete selected stem visible. In the long W1548 stand the
  // same crown is hard to distinguish from its neighbours at full extent.
  const zoom = focused && mark ? Math.max(1, Math.min(data.cells ? 2.5 : 5, 322 / Math.max(1, mark.height))) : 1
  const left = zoom > 1 && mark ? mark.x - 280 / zoom : 0
  const top = zoom > 1 && mark ? mark.y - mark.height / 2 - 192 / zoom : 0
  const unit = scale * zoom > 12 ? 5 : scale * zoom > 2 ? 10 : 50
  const paths = machines.map((m) => ({ ...m, ...machineAt(run.events, m.id, seconds) }))
  const count = run.trees.filter((t) => t.processed_s <= seconds).length
  return (
    <figure className="overflow-hidden rounded-md bg-[#103933] p-3 text-white">
      <div className="flex flex-wrap justify-between gap-x-2 text-xs">
        <span className="font-medium">{data.cells ? 'Quesnel · 0.28 ha' : 'Prince George · W1548-24'}</span>
        <span className="tabular-nums">
          {count} of {run.cut} felled
        </span>
      </div>
      <svg
        viewBox={[left, top, 560 / zoom, 384 / zoom].join(' ')}
        className="mx-auto block w-full max-h-96"
        role="img"
        aria-label={`Harvest replay. ${count} of ${run.cut} marked trees felled. Use Inspect tree to select a stem.`}
      >
        <defs>
          <pattern id={grid} width={unit * scale} height={unit * scale} patternUnits="userSpaceOnUse">
            <path d={`M0 ${unit * scale}V0H${unit * scale}`} fill="none" stroke="#336055" />
          </pattern>
        </defs>
        {overhead && (
          <>
            <rect x={left} y={top} width={560 / zoom} height={384 / zoom} fill={`url(#${grid})`} />
            <g transform={`translate(${left} ${top}) scale(${1 / zoom})`} fill="#cce8d9" fontSize="14">
              <text x="535" y="27">
                N
              </text>
              <path d="M540 31l-6 19 6-4 6 4Z" />
              <path d={`M8 360v6h${unit * scale * zoom}v-6`} stroke="#cce8d9" fill="none" strokeWidth="2" />
              <text x="8" y="354">
                {unit} m
              </text>
            </g>
          </>
        )}
        {data.cells?.map((cell) => (
          <path
            key={cell.id}
            d={cell.shape
              .flat()
              .map(
                (ring) =>
                  'M' +
                  ring
                    .map(([x, y]) => {
                      const p = project({ x, y })
                      return p.x + ',' + p.y
                    })
                    .join('L') +
                  'Z',
              )
              .join(' ')}
            fill={cell.id === 'H024' ? '#395f50' : '#214f46'}
            stroke={cell.id === 'H024' ? '#dbebc7' : '#75a493'}
            strokeWidth={cell.id === 'H024' ? 2 : 1}
          >
            <title>{cell.id}</title>
          </path>
        ))}
        {paths.map(
          ({ id, colour, travel }) =>
            (routes === 'both' || (id === 'H2' && routes === 'skidder')) && (
              <g key={id} stroke={colour} strokeOpacity=".65" strokeWidth={id === 'H1' ? 1 : 2}>
                {travel.map(({ start, end, empty }, i) => {
                  const a = project(start),
                    b = project(end)
                  return (
                    <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeDasharray={empty ? '5 4' : undefined} />
                  )
                })}
              </g>
            ),
        )}
        {stems.map((dot) => {
          const id = dot.stem.tree_id
          const cut = cuts.get(id)
          return (
            <StemSymbol
              key={id}
              dot={dot}
              marked={cut !== undefined}
              down={cut !== undefined && cut.processed_s <= seconds}
              onSelect={onSelect}
            />
          )
        })}
        <g pointerEvents="none">
          {mark && <circle cx={mark.x} cy={mark.y} r={mark.radius + 5} stroke="#fff" strokeWidth="2" fill="none" />}
          <rect
            x={landing.x - 10}
            y={landing.y - 10}
            width="20"
            height="20"
            rx="3"
            stroke={colours.Landing}
            strokeWidth="3"
            fill="#753d3b"
          />
          {paths.map(({ id, colour, position, label }) => {
            if (!position) return null
            const { x, y } = project(position)
            return (
              <g key={id} transform={`translate(${x},${y})`}>
                <path stroke={colour} strokeWidth="2" d="M0 0V-12" />
                <circle r="9" cy="-12" fill={colour} stroke="#12312b" strokeWidth="1.5" />
                <text textAnchor="middle" y="-8" fontSize="11" fontWeight="bold" fill="#12312b">
                  {label[0]}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
      <figcaption className="space-y-1 text-xs">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {Object.entries(colours).map(([label, colour]) => (
            <span key={label} className="inline-flex items-center gap-1">
              <MapSwatch color={colour} shape={label === 'Landing' ? 'square' : 'dot'} />
              {label}
            </span>
          ))}
        </div>
        <p className="text-white/75">
          {overhead
            ? 'Circle size reflects stem diameter.'
            : 'Heights follow the inventory. Crown shapes are illustrative.'}{' '}
          {routes !== 'none' && 'Dashed lines show empty skidder travel.'}
        </p>
      </figcaption>
    </figure>
  )
}
