import { AsyncResult, Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { CalculationTable } from '@/components/ui/calculation-results'
import { InlineAlert } from '@/components/ui/map-panels'
import { table } from '../forest-patches/project'
import { publishedUnit } from './observations'
import type { Plan } from './plan'
import { boardCheckCurrent } from './records'
import { boardCheckRunAtom } from './state/boardCheck'
import { failureText, settledSuccess } from '@/lib/state/results'

const pct = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const signed = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })

/**
 * The patch calculation run on the baseline alone at 2015 and 2018, beside the Board's figures. Run
 * on request and kept with the plan (`checks.board`), keyed to the area and baseline it read, so the
 * assessment record and the printed summary carry it and say when it is out of date. Its answer is
 * evidence to weigh, never a gate on the projections.
 */
export function BoardCheckSection({ plan }: { plan: Plan }) {
  const [run, check] = useOwnedRun(boardCheckRunAtom)
  const running = AsyncResult.isWaiting(run)
  const error = failureText(run, 'The check could not be run.')
  const none = settledSuccess(run) === 'none'
  const record = plan.checks?.board
  const current = boardCheckCurrent(plan)
  const published = publishedUnit(plan.area.district, plan.area.ndu)

  const neededFrom = 2015 - 20
  const gap =
    plan.area.baselineRead === undefined
      ? `No reporting-unit baseline was read from DataBC, so whether it holds every disturbance since ${neededFrom} is not known.`
      : plan.area.baselineRead.fromYear > neededFrom
        ? `The baseline was read from ${plan.area.baselineRead.fromYear}; 2015’s young forest includes disturbances from ${neededFrom}. Read it again from step 1.`
        : null
  const years =
    record && published
      ? record.years.flatMap((y) => {
          const board = published.observations.find((o) => o.year === y.year)
          return board ? [{ ...y, board: board.shares }] : []
        })
      : []
  const diffs = years
    .flatMap((y) => y.shares.map((s, i) => (s === null ? null : Math.abs(s - y.board[i]))))
    .filter((d): d is number => d !== null)

  return (
    <div className="space-y-2" data-testid="block-planning-board-check">
      <p className="text-xs text-muted-foreground">
        Runs the plan’s calculation on the baseline’s harvests alone at 2015 and 2018 and sets each class beside the
        Board’s figure. Fires are left out here, as the Board’s figures were built from licensees’ harvest records; the
        projections keep them. A difference tests the method and today’s records together: the Board used other
        inventories, and 2018 the revised 2017 guidance.
      </p>
      {running ? (
        <div className="flex items-center gap-2">
          <InlineAlert loading>
            Calculating 2015 and 2018 from {plan.baseline.length.toLocaleString()} disturbances. A whole unit takes a
            few minutes.
          </InlineAlert>
          <Button size="sm" variant="outline" onClick={() => check(Atom.Reset)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" disabled={!plan.baseline.length} onClick={() => check(plan)}>
          {record ? 'Run it again' : 'Run the check'}
        </Button>
      )}
      {!plan.baseline.length && (
        <p className="text-2xs text-muted-foreground">Read past disturbances from DataBC in step 1 first.</p>
      )}
      {record && !current && (
        <InlineAlert tone="warning">
          The area or baseline changed since this check ({record.ranOn}). Run it again before relying on it.
        </InlineAlert>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {none && <InlineAlert tone="info">The Board published nothing for this district and sub-unit.</InlineAlert>}
      {years.length > 0 && (
        <>
          {gap && <InlineAlert tone="warning">{gap}</InlineAlert>}
          <CalculationTable
            caption={`Share of young forest by patch size · modelled (Board, difference in points) · run ${record!.ranOn}`}
            rows={[...table.labels, 'Unclassified'].map((label, b) => ({ label, b }))}
            rowKey={(r) => r.label}
            columns={[
              { label: 'Patch size', render: (r) => r.label },
              ...years.map((y) => ({
                label: String(y.year),
                render: (r: { b: number }) => {
                  if (r.b === table.labels.length)
                    return y.unclassifiedHa === undefined
                      ? 'Rerun to measure'
                      : y.totalHa
                        ? y.unclassifiedHa.toFixed(2) +
                          ' ha · ' +
                          ((100 * y.unclassifiedHa) / y.totalHa).toFixed(2) +
                          '%'
                        : '—'
                  const modelled = y.shares[r.b]
                  return modelled === null
                    ? `— (${pct.format(y.board[r.b])}%)`
                    : `${pct.format(modelled)}% (${pct.format(y.board[r.b])}%, ${signed.format(modelled - y.board[r.b])})`
                },
              })),
            ]}
          />
          <p className="text-2xs text-muted-foreground">
            The printed gaps (50 to below 51 ha and above 100 to below 101 ha) stay in the denominator. Young forest
            modelled from harvests · {years.map((y) => `${y.year} ${pct.format(y.totalHa)} ha`).join(' · ')}
            {record?.firesLeftOut ? ` (${record.firesLeftOut.toLocaleString()} fires left out)` : ''}
            {diffs.length > 0 && ` · largest class difference ${pct.format(Math.max(...diffs))} points`}. A close match
            supports the inputs and method together; a wide one is a question to answer before relying on the
            projections, not a finding.
          </p>
        </>
      )}
    </div>
  )
}
