import { useState } from 'react'
import { StyledSelect } from '@/components/ui/styled-select'
import { formatGrade, samplesOf, scaleOf } from '@/lib/drillholes/grades'
import { bestIntervals, BRIDGE_M } from '@/lib/drillholes/intervals'
import { METALS, type HoleData, type Site } from '@/lib/drillholes/sites'
import { LogStrip } from './LogStrip'

const SHOWN = 3
const SELECT = 'h-8 rounded-md border bg-background px-2 text-xs'
const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const COPPER = METALS.findIndex(({ column }) => column === 'Cu')

/** One hole's geology and assays by depth, with its best intervals for one metal. */
export function DepthLog({
  hole,
  chosen,
  onMetal,
  mark,
  onMark,
}: {
  hole: HoleData & { site: Site }
  /** The metal last chosen for any hole; this one may not have it. */
  chosen: number | null
  onMetal: (metal: number) => void
  mark: number | null
  onMark: (depth: number) => void
}) {
  const { site, log, assays } = hole
  const available = METALS.map((_, metal) => metal).filter((metal) =>
    assays.some(({ values }) => values[metal] !== null),
  )
  const metal = [chosen, COPPER].find((each) => each !== null && available.includes(each)) ?? available[0] ?? null
  const [cutoffs, setCutoffs] = useState<Record<number, number>>({})
  const cutoff = metal === null ? 0 : (cutoffs[metal] ?? scaleOf(metal).usual)
  const samples = metal === null ? [] : samplesOf(assays, metal)
  const best = bestIntervals(samples, cutoff)
  const top = best.slice(0, SHOWN)
  const depth = [...log, ...assays].reduce((deepest, { to }) => Math.max(deepest, to), Math.max(1, site.length ?? 0))
  return (
    <section
      aria-label="Log by depth"
      className="flex min-h-96 min-w-0 flex-col rounded-xl border bg-card p-3 xl:min-h-0 xl:overflow-y-auto"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Log by depth</h3>
        {metal !== null && (
          <StyledSelect
            aria-label="Metal"
            value={String(metal)}
            onChange={(event) => onMetal(Number(event.target.value))}
            className={`${SELECT} w-36`}
          >
            {available.map((index) => (
              <option key={index} value={String(index)}>
                {METALS[index].label}
              </option>
            ))}
          </StyledSelect>
        )}
      </div>
      {metal !== null && (
        <section aria-label="Best intervals" className="mt-2 rounded-md border p-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-medium">Best intervals</h4>
            <StyledSelect
              aria-label="Lowest average grade"
              value={String(cutoff)}
              onChange={(event) => setCutoffs({ ...cutoffs, [metal]: Number(event.target.value) })}
              className={`${SELECT} w-40`}
            >
              {scaleOf(metal).cutoffs.map((ppm) => (
                <option key={ppm} value={String(ppm)}>
                  {formatGrade(metal, ppm)} or more
                </option>
              ))}
            </StyledSelect>
          </div>
          {top.length ? (
            <>
              <ul className="mt-1">
                {top.map(({ from, to, grade, highest, peak }) => (
                  <li key={from}>
                    <button
                      type="button"
                      onClick={() => onMark(peak)}
                      className="flex w-full flex-wrap justify-between gap-x-3 rounded-sm px-1 py-1 text-left tabular-nums hover:bg-muted"
                    >
                      <span className="font-medium">
                        {metres.format(to - from)} m at {formatGrade(metal, grade)}
                      </span>
                      <span className="text-muted-foreground">
                        {metres.format(from)} to {metres.format(to)} m, highest {formatGrade(metal, highest)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-muted-foreground">
                {best.length > SHOWN && `Top ${SHOWN} of ${best.length}. `}
                Length is along the hole, not true thickness. Up to {BRIDGE_M} m of lower rock can be included.
              </p>
            </>
          ) : (
            <p className="mt-1 text-muted-foreground">No sample reaches this grade.</p>
          )}
        </section>
      )}
      {log.length || assays.length ? (
        <LogStrip depth={depth} log={log} samples={samples} metal={metal} best={top} mark={mark} onMark={onMark} />
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          The database has this hole’s location and direction, with no log or assays.
        </p>
      )}
      {log.length > 0 && metal === null && (
        <p className="mt-2 text-xs text-muted-foreground">No assays for these metals in the database.</p>
      )}
    </section>
  )
}
