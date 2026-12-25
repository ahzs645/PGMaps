import { InfoTip } from '@/components/ui/info-tip'
import { isBorneOut, isChecked } from '@/lib/drillholes/estimate'
import { formatGrade, scaleOf } from '@/lib/drillholes/grades'
import { cn } from '@/lib/utils'
import type { Estimate } from './useEstimate'

const count = new Intl.NumberFormat('en-CA')

/** One line over the 3D view: how far to trust its estimate. The figures behind that, and what it is not, are a press away. */
export function EstimateNote({ metal, estimate, from }: { metal: number; estimate: Estimate; from: number }) {
  return (
    <section
      aria-label="Estimate between holes"
      className="absolute left-1 top-6 rounded-sm bg-card/80 px-1 text-2xs text-foreground"
    >
      <Verdict estimate={estimate} from={from} grade={formatGrade(metal, scaleOf(metal).breaks[from - 2])} />
    </section>
  )
}

function Verdict({ estimate, from, grade }: { estimate: Estimate; from: number; grade: string }) {
  if (estimate === 'working') return <p>Estimating…</p>
  if (estimate === 'failed') return <p>This browser could not work it out.</p>
  if (estimate === 'too-few') return <p>Needs two holes assayed for this metal.</p>
  if (!estimate.model.cells.length) return <p>No two holes are this close.</p>
  const check = estimate.checks[from - 2]
  const { measured, estimated, both } = check
  const checked = isChecked(check)
  const solid = isBorneOut(check)
  const poor = checked && !solid
  return (
    <div className="flex items-center gap-1">
      <p className={cn(poor && 'text-warning')}>
        {!checked
          ? 'A guess, with too little to check it'
          : estimated
            ? `A guess, right ${Math.round((both / estimated) * 100)}% of the time`
            : 'A guess, nowhere likely'}
      </p>
      <InfoTip label="About this estimate">
        Where the samples nearby make {grade} or more possible
        {solid ? ', and in solid colour where they make it likely' : ''}.{' '}
        {!solid && 'It is drawn faint because its check does not bear it out. '}
        It knows nothing of the geology, no qualified person has reviewed it, and it is not a mineral resource estimate.
        {checked && (
          <span className="mt-2 block">
            Checked by hiding each hole in turn.{' '}
            {estimated > 0 && `Of ${count.format(estimated)} samples it called likely, ${count.format(both)} were. `}
            It found {count.format(both)} of the {count.format(measured)} that are.
          </span>
        )}
      </InfoTip>
    </div>
  )
}
