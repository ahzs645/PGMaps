import type { ReactNode } from 'react'
import { useMemo } from 'react'
import { MarkedBar } from '@/components/ui/marked-bar'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { scheduleColour } from '../block-planning/colors'
import type { Plan } from '../block-planning/plan'
import type { Given } from './answers'
import type { BlockFacts } from './auto/facts'
import { planGaps } from './auto/gaps'
import { compareSchedules, timeline, type ScheduleSummary, type TimelineRow } from './compare'
import { m3 } from './sales/saleFacts'

const n0 = (n: number) => Math.round(n).toLocaleString('en-CA')

/** The figures compared, once each, for the table and for the phone's cards. */
function measures(rows: readonly ScheduleSummary[]) {
  const top = (of: (r: ScheduleSummary) => number) => Math.max(0, ...rows.map(of))
  const hectares = top((r) => r.hectares)
  const volume = top((r) => r.volume)
  const eca = top((r) => Math.max(r.peak?.percent ?? 0, r.peak?.limit ?? 0)) * 1.05
  const basin = rows[0]?.peak?.basin
  return [
    {
      id: 'cut',
      label: 'Cut',
      cell: (r: ScheduleSummary) => (r.cut ? `${n0(r.hectares)} ha` : 'Nothing cut'),
      note: (r: ScheduleSummary) => (r.cut ? `${r.cut} ${r.cut === 1 ? 'block' : 'blocks'}, ${r.years}` : undefined),
      bar: (r: ScheduleSummary, color: string) => <MarkedBar value={r.hectares} max={hectares} color={color} />,
    },
    {
      id: 'volume',
      label: 'Volume',
      cell: (r: ScheduleSummary) =>
        !r.cut ? '0 m³' : r.unmeasured === r.cut ? 'Not checked' : m3(r.volume, r.unmeasured, r.cut) + ' m³',
      note: (r: ScheduleSummary) => (r.unmeasured && r.unmeasured < r.cut ? `${r.unmeasured} not checked` : undefined),
      bar: (r: ScheduleSummary) => <MarkedBar value={r.cut && r.unmeasured === r.cut ? null : r.volume} max={volume} />,
    },
    {
      id: 'eca',
      // One watershed for every schedule, so it is named once, without the kind of boundary it is.
      label: basin ? `Clearing · ${basin.split(' · ').at(-1)}` : 'Watershed clearing',
      cell: (r: ScheduleSummary) =>
        r.peak
          ? `${r.unread ? 'at least ' : ''}${r.peak.percent.toFixed(1)}%${r.peak.limit ? ` of ${r.peak.limit}% limit` : ''}`
          : 'Not checked',
      note: (r: ScheduleSummary) =>
        r.peak &&
        [
          r.peak.over && 'Over the limit',
          `Highest in ${r.peak.year}`,
          r.cut > r.unread && `cutting adds ${r.unread ? 'at least' : 'up to'} ${r.peak.added.toFixed(1)} points`,
          r.unread && `${r.unread} ${r.unread === 1 ? 'block' : 'blocks'} not checked`,
        ]
          .filter(Boolean)
          .join(' · '),
      bar: (r: ScheduleSummary, color: string) => (
        <MarkedBar value={r.peak?.percent ?? null} max={eca} mark={r.peak?.limit} color={color} />
      ),
    },
    {
      id: 'rules',
      label: 'Rules',
      cell: (r: ScheduleSummary) =>
        !r.cut
          ? '–'
          : r.short
            ? `${r.short} fall${r.short === 1 ? 's' : ''} short`
            : r.unchecked === r.cut
              ? 'Not checked'
              : 'None fall short',
      note: (r: ScheduleSummary) =>
        [r.settle && `${r.settle} to settle`, r.unchecked && `${r.unchecked} not checked`].filter(Boolean).join(' · '),
      bar: undefined,
    },
  ]
}

/** What the comparison counts. It sits behind the section's one information button. */
export function AboutSchedules() {
  const { assume } = useMyDefaults()
  return (
    <>
      <span className="block">
        Bars compare the schedules within one column. The dark line is the order’s limit for that watershed. Volume and
        rules cover the blocks checked, and say how many were not.
      </span>
      <span className="mt-1 block">
        Watershed clearing is the highest yearly ECA in the 50 years from the first planned cut. Every schedule is read
        in the same watershed: the one closest to its limit, or the one cutting changes most where none has a limit. It
        recovers in a straight line over {assume.recovery} years.
      </span>
      <span className="mt-1 block">Young forest patches are under Compare patches.</span>
    </>
  )
}
export function AboutTimeline() {
  const { assume } = useMyDefaults()
  return (
    <>
      A cut counts as grown up {assume.greenUp} years after it, or when its own surveys say so, and as beside when
      within {assume.beside} m. Both are your assumptions, set in My defaults, and not field checks. Where the two bars
      overlap, the openings may have to be added together against the size limit.
    </>
  )
}

/** Every schedule on the same terms, with a small bar under each figure to compare down the column. */
export function CompareSchedules({
  plan,
  rows,
  facts,
  blockIds,
  answers,
  scheduleId,
}: {
  plan: Plan
  rows: Parameters<typeof compareSchedules>[0]['rows']
  facts: BlockFacts[]
  blockIds: readonly string[]
  answers: (scheduleId: string) => ReadonlyMap<string, Given[]>
  scheduleId: string
}) {
  const { assume } = useMyDefaults()
  const phone = useIsMobile()
  const dark = useTheme().resolvedTheme === 'dark'
  const summaries = useMemo(
    () => compareSchedules({ plan, rows, facts, blockIds, answers, recovery: assume.recovery }),
    [plan, rows, facts, blockIds, answers, assume.recovery],
  )
  const columns = measures(summaries)
  /** The colours the patch graphs give the same schedules. */
  const colour = (row: ScheduleSummary) => scheduleColour(summaries.indexOf(row), dark)
  const value = (column: (typeof columns)[number], row: ScheduleSummary): ReactNode => (
    <>
      <span className="block tabular-nums">{column.cell(row)}</span>
      {column.bar && <span className="my-0.5 block">{column.bar(row, colour(row))}</span>}
      {column.note(row) && <span className="block text-xs text-muted-foreground">{column.note(row)}</span>}
    </>
  )
  if (phone)
    return (
      <div className="mt-2">
        <ul className="divide-y border-y" aria-label="Schedules compared">
          {summaries.map((row) => (
            <li key={row.id} className="py-2.5 text-sm">
              <p className="font-semibold">
                {row.name}
                {row.id === scheduleId && <span className="font-normal text-muted-foreground"> · open now</span>}
              </p>
              <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2">
                {columns.map((column) => (
                  <div key={column.id} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{column.label}</dt>
                    <dd>{value(column, row)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>
    )
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[44rem] table-fixed text-sm" aria-label="Schedules compared">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1.5 pr-3 font-medium">Schedule</th>
            {columns.map((c) => (
              <th key={c.id} className="px-2 font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {summaries.map((row) => (
            <tr key={row.id} className={row.id === scheduleId ? 'bg-muted/60 align-top' : 'align-top'}>
              <th scope="row" className="py-2 pr-3 text-left font-medium">
                {row.name}
              </th>
              {columns.map((c) => (
                <td key={c.id} className="px-2 py-2">
                  {value(c, row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const besideText = (row: TimelineRow) => {
  if (!row.own) return 'Not cut in this schedule'
  const { mapped, planned } = row.youngAtCut
  const parts = [
    mapped && `${mapped} mapped ${mapped === 1 ? 'opening' : 'openings'}`,
    planned.length && planned.join(', '),
  ].filter(Boolean)
  return (
    `Cut ${row.own.from}, grown up by ${row.own.to}` +
    (parts.length
      ? ` · beside ${parts.join(' and ')} not grown up${row.clear ? `, clear from ${row.clear}` : ''}`
      : row.read
        ? row.beside.some((s) => s.from < row.own!.from)
          ? ' · openings beside it have grown up by then'
          : ' · nothing young beside it'
        : ' · mapped openings beside it not checked') +
    (row.leaveUntil ? ` · fertilized, asked to be left until ${row.leaveUntil}` : '')
  )
}

/** When each block is cut and grows up, with the openings beside it, so clashes show as overlap. */
export function BlockTimeline({
  plan,
  facts,
  blockIds,
  scheduleId,
  blockId,
  choose,
}: {
  plan: Plan
  facts: BlockFacts[]
  blockIds: readonly string[]
  scheduleId: string
  blockId: string
  choose: (blockId: string) => void
}) {
  const { assume } = useMyDefaults()
  const { rows, span } = useMemo(
    () => timeline(plan, scheduleId, blockIds, facts, planGaps(plan, scheduleId, assume.beside), assume),
    [plan, scheduleId, blockIds, facts, assume],
  )
  const at = (year: number) =>
    ((Math.max(span.from, Math.min(span.to, year)) - span.from) / (span.to - span.from)) * 100
  const box = (from: number, to: number) => ({ left: at(from) + '%', width: Math.max(0.5, at(to) - at(from)) + '%' })
  const step = span.to - span.from > 40 ? 20 : 10
  const ticks = Array.from({ length: 12 }, (_, i) => Math.ceil(span.from / step) * step + i * step).filter(
    (y) => y <= span.to,
  )
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-5 rounded-sm bg-primary" /> This block, cut to grown up
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-5 rounded-sm bg-muted-foreground/50" /> Openings beside it, not grown up
        </span>
      </div>
      <ul className="mt-2 divide-y border-y" aria-label="Block timeline">
        {rows.map((row) => (
          <li
            key={row.id}
            className={
              'grid gap-x-3 gap-y-1 py-2 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]' +
              (row.id === blockId ? ' bg-muted/60' : '')
            }
          >
            <span className="min-w-0">
              <button
                type="button"
                className="text-left font-medium text-primary underline"
                aria-pressed={row.id === blockId}
                onClick={() => choose(row.id)}
              >
                {row.name}
              </button>
              <span className="text-xs text-muted-foreground"> {row.hectares.toFixed(1)} ha</span>
            </span>
            <span className="min-w-0">
              <span aria-hidden="true" className="relative block h-6">
                {ticks.map((y) => (
                  <span key={y} className="absolute inset-y-0 w-px bg-border" style={{ left: at(y) + '%' }} />
                ))}
                {row.own && (
                  <span className="absolute top-0.5 h-2 rounded-sm bg-primary" style={box(row.own.from, row.own.to)} />
                )}
                {row.beside.map((s) => (
                  <span
                    key={s.from}
                    className="absolute bottom-0.5 h-2 rounded-sm bg-muted-foreground/50"
                    style={box(s.from, s.to)}
                  />
                ))}
              </span>
              <span className="block text-xs text-muted-foreground">{besideText(row)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div aria-hidden="true" className="grid gap-x-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <span className="hidden sm:block" />
        <span className="relative block h-5 text-xs tabular-nums text-muted-foreground">
          {ticks.map((y) => (
            <span
              key={y}
              className="absolute top-0.5 -translate-x-1/2 whitespace-nowrap"
              style={{ left: Math.min(96, Math.max(4, at(y))) + '%' }}
            >
              {y}
            </span>
          ))}
        </span>
      </div>
    </div>
  )
}
