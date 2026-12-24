import { StyledSelect } from '@/components/ui/styled-select'
import type { HoldOut } from '@/lib/drillholes/estimate'
import { formatGrade, scaleOf } from '@/lib/drillholes/grades'
import { cn } from '@/lib/utils'
import type { Estimate } from './useEstimate'

const REACHES = [25, 50, 100]
/** Fewer measured lengths than this say little about how good an estimate is. */
const LEAST_COMPARED = 50
const SELECT = 'h-8 rounded-md border bg-background px-2 text-xs'
const count = new Intl.NumberFormat('en-CA')

/** What an estimate shows, and how it did against holes it was not told about. */
export function EstimateBar({
  metal,
  estimate,
  from,
  onFrom,
  reach,
  onReach,
}: {
  metal: number
  estimate: Estimate
  /** The grade class shown and up, 1 to 5. */
  from: number
  onFrom: (from: number) => void
  reach: number
  onReach: (reach: number) => void
}) {
  const { breaks } = scaleOf(metal)
  const grade = formatGrade(metal, breaks[from - 2])
  return (
    <section aria-label="Estimate between holes" className="mt-2 rounded-md border p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto font-medium max-sm:basis-full">Between holes</h4>
        <StyledSelect
          aria-label="Lowest grade shown"
          value={String(from)}
          onChange={(event) => onFrom(Number(event.target.value))}
          className={`${SELECT} max-sm:flex-1 sm:w-36`}
        >
          {breaks.map((least, index) => (
            <option key={least} value={String(index + 2)}>
              {formatGrade(metal, least)} or more
            </option>
          ))}
        </StyledSelect>
        <StyledSelect
          aria-label="Distance from holes"
          value={String(reach)}
          onChange={(event) => onReach(Number(event.target.value))}
          className={`${SELECT} max-sm:flex-1 sm:w-28`}
        >
          {REACHES.map((metres) => (
            <option key={metres} value={String(metres)}>
              Within {metres} m
            </option>
          ))}
        </StyledSelect>
      </div>
      <Verdict estimate={estimate} from={from} grade={grade} />
      <p className="mt-1 text-muted-foreground">
        Colour between holes is a computer’s guess from distance alone. It knows nothing of the geology, no qualified
        person has reviewed it, and it is not a mineral resource estimate.
      </p>
    </section>
  )
}

function Verdict({ estimate, from, grade }: { estimate: Estimate; from: number; grade: string }) {
  if (estimate === 'working') return <p className="mt-1">Estimating…</p>
  if (estimate === 'failed') return <p className="mt-1">The estimate could not be worked out in this browser.</p>
  if (estimate === 'too-few') return <p className="mt-1">This needs two or more holes assayed for the metal.</p>
  if (!estimate.model.cells.length) return <p className="mt-1">No two holes are close enough. Try a longer distance.</p>
  const check: HoldOut = estimate.checks[from - 2]
  const { compared, measured, estimated, both } = check
  if (compared < LEAST_COMPARED || !measured)
    return <p className="mt-1">Too little was measured at {grade} or more to check this estimate.</p>
  const poor = both * 2 < estimated || both * 2 < measured
  return (
    <p className={cn('mt-1', poor && 'text-warning')}>
      Checked by hiding each hole in turn.{' '}
      {estimated
        ? `Of ${count.format(estimated)} samples it put at ${grade} or more, ${count.format(both)} were.`
        : `It put no sample at ${grade} or more.`}{' '}
      It found {count.format(both)} of the {count.format(measured)} that are.
    </p>
  )
}
