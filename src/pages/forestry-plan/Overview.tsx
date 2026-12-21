import { Check } from 'lucide-react'
import type { Plan } from '../block-planning/plan'
import { checkIds, checks, currentNotes, selection, type Note } from './selection'

const columns = [...checkIds, 'impact'] as const
const labels: Record<(typeof columns)[number], string> = {
  'road-design': 'Road',
  'standards-unit-builder': 'Net area',
  'timber-volume': 'Volume',
  'thlb-impact': 'THLB',
  eca: 'ECA',
  'fuel-types': 'Fuel',
  'visual-quality': 'Views',
  impact: 'Impact',
}

/** Which checks each block has under one schedule, so a plan of many blocks shows its gaps at a glance. */
export function Overview({
  plan,
  rows,
  scheduleId,
  blockId,
  choose,
}: {
  plan: Plan
  rows: Note[]
  scheduleId: string
  blockId: string
  choose: (blockId: string) => void
}) {
  const schedule = plan.schedules.find((s) => s.id === scheduleId)
  return (
    <section aria-label="All blocks" className="mt-5 border-t pt-4">
      <h2 className="text-lg font-semibold">All blocks · {schedule?.name}</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">Block</th>
              <th className="px-2 font-medium">Harvest</th>
              <th className="px-2 text-right font-medium">Gross ha</th>
              {columns.map((id) => (
                <th key={id} className="px-2 text-center font-medium">
                  {labels[id]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {plan.blocks.map((b) => {
              const chosen = selection(plan, b.id, scheduleId)!
              const saved = currentNotes(rows, plan, chosen.pick)
              return (
                <tr key={b.id} className={b.id === blockId ? 'bg-muted/60' : undefined}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                    <button
                      type="button"
                      className="text-primary underline"
                      aria-pressed={b.id === blockId}
                      onClick={() => choose(b.id)}
                    >
                      {b.name}
                    </button>
                  </th>
                  <td className="whitespace-nowrap px-2">{chosen.year ?? 'Not cut'}</td>
                  <td className="px-2 text-right tabular-nums">{chosen.hectares.toFixed(1)}</td>
                  {columns.map((id) => {
                    const result = saved.find((n) => n.tool === id)
                    const name = id === 'impact' ? 'Block impact' : checks[id][0]
                    return (
                      <td
                        key={id}
                        className="px-2 text-center"
                        title={result ? name + ': ' + result.summary : undefined}
                      >
                        {result ? (
                          <>
                            <Check className="mx-auto size-4 text-primary" aria-hidden="true" />
                            <span className="sr-only">Saved</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground" aria-label="Not checked">
                            –
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
