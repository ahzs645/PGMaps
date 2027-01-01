import { Button } from '@/components/ui/button'
import { linePath } from '@/lib/chartMarks'

interface Flow {
  id: string
  from: string
  to: string
  value: number
}

interface Props<T extends Flow> {
  /** One row per directed pair, in reading order. The first occurrence sets the order of each column. */
  flows: readonly T[]
  headings: [string, string, string]
  /** Optional long names beside short codes when the diagram is wide. */
  names?: Readonly<Record<string, string>>
  targetOrder?: readonly string[]
  label: (flow: T) => string
  colour: string
  selected: string
  onSelect: (id: string) => void
}

/** Join two translated copies of the same curve. Keep its ends and centre horizontal. */
function ribbonPath(from: number, middle: number, to: number, width: number) {
  const top = [
    { x: 0, y: from },
    { x: 4, y: from },
    { x: 46, y: middle },
    { x: 54, y: middle },
    { x: 96, y: to },
    { x: 100, y: to },
  ]
  const bottom = top.map(({ x, y }) => ({ x, y: y + width })).reverse()
  return linePath(top, 'monotone') + linePath(bottom, 'monotone')!.replace(/^M/, 'L') + 'Z'
}

/** Keep the same scale across both ends and the middle. Fan out there to give even the
 * thinnest ribbon a full-size button. The gaps at either end take the rest of the height. */
function layout<T extends Flow>(flows: readonly T[], order?: readonly string[]) {
  const rows = flows.filter((row) => row.value > 0 && Number.isFinite(row.value))
  if (!rows.length) return
  const left = [...new Set(rows.map((row) => row.from))]
  const right = [...new Set(rows.map((row) => row.to))]
  if (order) {
    const rank = new Map(order.map((id, i) => [id, i]))
    right.sort((a, b) => (rank.get(a) ?? order.length) - (rank.get(b) ?? order.length))
    rows.sort((a, b) => left.indexOf(a.from) - left.indexOf(b.from) || right.indexOf(a.to) - right.indexOf(b.to))
  }
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const scale = Math.min(120 / total, 48 / Math.max(...rows.map((row) => row.value)))
  let height = 0
  const ribbons = rows.map((row) => {
    const width = row.value * scale
    const slot = Math.max(40, width + 12)
    const middle = height + (slot - width) / 2
    height += slot
    return { row, width, middle, from: 0, to: 0 }
  })
  function column(keys: string[], side: 'from' | 'to') {
    const gap = (height - total * scale) / keys.length
    let y = gap / 2
    return keys.map((key) => {
      const top = y
      for (const band of ribbons) {
        if (band.row[side] !== key) continue
        band[side] = y
        y += band.width
      }
      const size = y - top
      y += gap
      return { key, top, height: size }
    })
  }
  return { height, ribbons, from: column(left, 'from'), to: column(right, 'to') }
}

/** A two-column Sankey diagram for a small number of pairs. */
export function FlowDiagram<T extends Flow>({
  flows,
  headings,
  names,
  targetOrder,
  label,
  colour,
  selected,
  onSelect,
}: Props<T>) {
  const chart = layout(flows, targetOrder)
  if (!chart) return null
  const { ribbons, height } = chart
  const active = ribbons.find(({ row }) => row.id === selected)?.row
  // At a crossing the selected ribbon stays on top. Buttons remain in reading order.
  const layers = [...ribbons].sort((a, b) => Number(a.row === active) - Number(b.row === active))
  const ends = (side: 'from' | 'to') => (
    <div className="relative" aria-hidden>
      {chart[side].map(({ key, ...box }) => (
        <div key={key} style={box} className="absolute inset-x-0 flex items-center">
          <span
            className={side === 'from' ? 'absolute right-0 h-full w-1.5' : 'absolute left-0 h-full w-1.5'}
            style={{ backgroundColor: colour }}
          />
          <span
            className={side === 'from' ? 'w-full truncate pr-4 text-right' : 'w-full truncate pl-4'}
            title={names?.[key]}
          >
            <span className={active?.[side] === key ? 'font-bold' : 'font-medium'}>{key}</span>
            {names?.[key] && <span className="ml-1.5 text-xs [@container(max-width:46rem)]:hidden">{names[key]}</span>}
          </span>
        </div>
      ))}
    </div>
  )
  return (
    <div
      className="[container-type:inline-size] text-sm tabular-nums"
      role="group"
      aria-label={headings.join(' · ')}
      data-chart-container
    >
      <div className="grid grid-cols-[1fr_auto_1fr] text-xs font-medium text-muted-foreground" aria-hidden>
        <span
          className={
            names
              ? '[@container(min-width:46rem)]:w-56 [@container(min-width:46rem)]:pr-4 [@container(min-width:46rem)]:text-right'
              : undefined
          }
        >
          {headings[0]}
        </span>
        <span>{headings[1]}</span>
        <span
          className={
            names
              ? 'justify-self-end [@container(min-width:46rem)]:w-56 [@container(min-width:46rem)]:pl-4'
              : 'text-right'
          }
        >
          {headings[2]}
        </span>
      </div>
      <div
        className={
          names
            ? 'grid grid-cols-[14rem_1fr_14rem] [@container(max-width:46rem)]:grid-cols-[2.5rem_1fr_2.5rem]'
            : 'grid grid-cols-[5rem_1fr_5rem]'
        }
        style={{ height }}
      >
        {ends('from')}
        <div className="relative">
          <svg
            aria-hidden
            viewBox={`0 0 100 ${height}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full"
          >
            {layers.map(({ row, from, middle, to, width }) => (
              <path
                key={row.id}
                d={ribbonPath(from, middle, to, width)}
                fill={colour}
                className={row.id === selected ? 'cursor-pointer' : 'cursor-pointer opacity-65 hover:opacity-85'}
                onClick={() => onSelect(row.id)}
              >
                <title>{label(row)}</title>
              </path>
            ))}
          </svg>
          {ribbons.map(({ row, middle, width }) => (
            <Button
              key={row.id}
              type="button"
              size="xs"
              touchSize="sm"
              variant={row.id === selected ? 'default' : 'outline'}
              aria-label={label(row)}
              aria-pressed={row.id === selected}
              onClick={() => onSelect(row.id)}
              className="absolute left-1/2 min-w-10 -translate-x-1/2 -translate-y-1/2"
              style={{ top: middle + width / 2 }}
            >
              {row.value.toLocaleString('en-CA')}
            </Button>
          ))}
        </div>
        {ends('to')}
      </div>
    </div>
  )
}
