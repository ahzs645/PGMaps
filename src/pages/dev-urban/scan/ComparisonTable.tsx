import type { ReactNode } from 'react'
import { formatNumber, formatPercent } from '@/lib/format'
import type { comparisonRows } from './report'

function comparisonValue(label: string, value: number | null, change = false) {
  if (value == null) return '—'
  const signDisplay = change ? 'exceptZero' : 'auto'
  if (label === 'Coverage')
    return change
      ? `${formatNumber(value * 100, { maximumFractionDigits: 2, signDisplay })} pp`
      : formatPercent(value, { maximumFractionDigits: 2 })
  return formatNumber(value, {
    maximumFractionDigits: label === 'Floor area ratio' ? 4 : label === 'Records per hectare' ? 2 : 0,
    signDisplay,
    notation: Math.abs(value) > 999_999 ? 'compact' : 'standard',
  })
}

export function ComparisonTable({ label, heading, children }: { label: string; heading: string; children: ReactNode }) {
  return (
    <table className="w-full table-fixed text-right text-xs tabular-nums [overflow-wrap:anywhere]" aria-label={label}>
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="w-[34%] pb-1 text-left font-medium">
            {heading}
          </th>
          <th scope="col" className="pb-1 font-medium">
            Existing
          </th>
          <th scope="col" className="pb-1 font-medium">
            Proposed
          </th>
          <th scope="col" className="pb-1 font-medium">
            Change
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

export function ComparisonRow({
  metric,
  baseline,
  children,
}: {
  metric?: ReturnType<typeof comparisonRows>[number]
  baseline?: boolean
  children: ReactNode
}) {
  const { label = '', existing = null, proposed = null, change = null } = metric ?? {}
  return (
    <tr className="border-t border-border/70">
      <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">
        {children}
      </th>
      <td className={baseline === true ? 'font-semibold' : undefined}>{comparisonValue(label, existing)}</td>
      <td className={baseline === false ? 'font-semibold' : undefined}>{comparisonValue(label, proposed)}</td>
      <td>{comparisonValue(label, change, true)}</td>
    </tr>
  )
}
