import { InfoTip } from '@/components/ui/info-tip'
import { isBorneOut, isChecked, LEAST_LIKELY } from '@/lib/drillholes/estimate'
import { formatGrade, scaleOf } from '@/lib/drillholes/grades'
import { cn } from '@/lib/utils'
import type { Estimate } from './useEstimate'

const count = new Intl.NumberFormat('en-CA')
const percent = (part: number, total: number) => Math.round((part / total) * 100) + '%'

/** Keep the cut-off and the check together, even when no likely intervals could be tested. */
export function EstimateNote({
  metal,
  estimate,
  from,
  recordedOnly,
  color,
}: {
  metal: number
  estimate: Estimate
  from: number
  color: string
  recordedOnly: boolean
}) {
  return (
    <section
      aria-label="Estimate between holes"
      className="absolute left-1 top-6 max-w-[calc(100%_-_3.5rem)] rounded-sm bg-card/95 px-1.5 py-1 text-2xs tabular-nums text-foreground shadow-sm"
    >
      {recordedOnly && <p>Recorded directions only</p>}
      <Verdict
        color={color}
        estimate={estimate}
        from={from}
        grade={formatGrade(metal, scaleOf(metal).breaks[from - 2])}
      />
    </section>
  )
}

function Verdict({ estimate, from, grade, color }: { color: string; estimate: Estimate; from: number; grade: string }) {
  if (estimate === 'working') return <p>Estimating…</p>
  if (estimate === 'failed') return <p>This browser could not work it out.</p>
  if (estimate === 'too-few') return <p>Needs two holes with enough assay data.</p>
  if (!estimate.model.cells.length) return <p>No cells within reach of two assayed holes.</p>
  const check = estimate.checks[from - 2]
  const { available, compared, testedHoles, measured, estimated, likelyHoles, both } = check
  const solid = isBorneOut(check)
  return (
    <div className="flex items-start gap-1">
      <div>
        <p className="flex items-center gap-1 font-medium">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: color }} />
          {grade}+ · {compared ? `Checked ${percent(compared, available)}` : 'No independent check'}
        </p>
        <p className={cn(!solid && 'text-warning')}>
          {!isChecked(check)
            ? 'Too little evidence · faint only'
            : !estimated
              ? 'None predicted likely'
              : `${percent(both, estimated)} of likely calls correct${measured ? ` · ${percent(both, measured)} of hits found` : ''}${solid ? '' : ' · faint only'}`}
        </p>
      </div>
      <InfoTip label="About this estimate">
        Teal shows the chance of {grade} or more. The 3D surfaces start at 30%, 50% (likely) and 75%. Sections fade out
        at 20%. Thick bars show observed intervals reaching the cut-off. The grid spacing is{' '}
        {estimate.model.cell.toFixed(1)} m.
        <span className="mt-2 block">
          Each hole was hidden before fitting. At least two other holes could predict {count.format(compared)} of{' '}
          {count.format(available)} two-metre intervals across {count.format(testedHoles)} hidden holes.
          {estimated > 0 && ` Of ${count.format(estimated)} likely calls, ${count.format(both)} were right.`}
          {measured > 0 && ` Found ${count.format(both)} of ${count.format(measured)} at or above the cut-off.`}
        </span>
        {!solid && (
          <span className="mt-2 block">
            Solid colour needs at least 50 comparisons and {LEAST_LIKELY} likely calls across two or more hidden holes (
            {likelyHoles} here), with at least half right.
          </span>
        )}
        <span className="mt-2 block">
          Straight paths and estimated positions can shift this picture. It ignores geological boundaries, has no
          qualified review and is not a mineral resource estimate.
        </span>
      </InfoTip>
    </div>
  )
}
