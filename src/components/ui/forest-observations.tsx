import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useMemo } from 'react'
import { indices, pairedMeans, type SentinelPair } from '@/lib/forestry/sentinel'

export function indexValue(value?: number, signed = false) {
  return value == null ? '—' : (signed && value >= 0.005 ? '+' : '') + value.toFixed(2)
}

export function ForestObservations({ pair }: { pair: SentinelPair }) {
  const means = useMemo(() => pairedMeans(pair), [pair])
  return (
    <div className="space-y-1 text-xs tabular-nums">
      <p className="font-medium">
        {pair.start.day} → {pair.end.day}
      </p>
      {means ? (
        <>
          <TableFrame>
            <EngineeringTable compact className="w-full text-right">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="text-left font-normal">Index</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {indices.map((index) => (
                  <tr key={index} className="border-t">
                    <th className="py-1 text-left font-medium">{index.toUpperCase()}</th>
                    <td>{indexValue(means.before[index])}</td>
                    <td>{indexValue(means.after[index])}</td>
                    <td>{indexValue(means.after[index] - means.before[index], true)}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <p className="text-muted-foreground">
            {means.count.toLocaleString('en-CA')} of {pair.end.count.toLocaleString('en-CA')} paired {pair.end.spacing}{' '}
            m plots
          </p>
        </>
      ) : (
        <p>No clear plots on both dates. Baseline applies.</p>
      )}
    </div>
  )
}
