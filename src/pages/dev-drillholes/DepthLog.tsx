import { useState } from 'react'
import { ToggleChip } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import type { Match } from '@/lib/drillholes/formations'
import { formatGrade, metalToShow, samplesOf, scaleOf } from '@/lib/drillholes/grades'
import { bestIntervals, BRIDGE_M, usefulCutoffs } from '@/lib/drillholes/intervals'
import { rockDepth } from '@/lib/drillholes/layers'
import { METALS, type HoleData, type Site } from '@/lib/drillholes/sites'
import { LogStrip } from './LogStrip'
import type { Pointing } from './pointing'
import type { RockColors } from './useRockColors'

const SHOWN = 3
const SELECT = 'h-8 rounded-md border bg-background px-2 text-xs'
const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

/** One hole's geology and assays by depth, with its best intervals for one metal. */
export function DepthLog({
  hole,
  rocks,
  pointing,
  chosen,
  onMetal,
  mark,
  onMark,
  matches,
  rock = hole.site.underground ? null : rockDepth(hole.log),
}: {
  hole: HoleData & { site: Site }
  rocks: RockColors
  pointing: Pointing
  /** The metal last chosen for any hole; this one may not have it. */
  chosen: number | null
  onMetal: (metal: number) => void
  mark: number | null
  onMark: (depth: number) => void
  /** The unit of each entry of the log, once the layers ask for them. */
  matches: readonly (Match | null)[] | null
  /** Where rock starts, in metres down the hole, when a study says; otherwise read off the log. */
  rock?: number | null
}) {
  const { site, log, assays } = hole
  const available = METALS.map((_, metal) => metal).filter((metal) =>
    assays.some(({ values }) => values[metal] !== null),
  )
  const metal = metalToShow(chosen, available)
  const [together, setTogether] = useState(false)
  const all = together && available.length > 1
  const [cutoffs, setCutoffs] = useState<Record<number, number>>({})
  const samples = metal === null || all ? [] : samplesOf(assays, metal)
  const offered = metal === null ? [] : usefulCutoffs(samples, scaleOf(metal).cutoffs)
  const wanted = metal === null ? 0 : (cutoffs[metal] ?? scaleOf(metal).usual)
  // The nearest this hole reaches: its own choice of cut-offs is shorter than the metal's.
  const cutoff = offered.filter((each) => each <= wanted).at(-1) ?? offered[0]
  const best = cutoff === undefined ? [] : bestIntervals(samples, cutoff)
  const top = best.slice(0, SHOWN)
  const shown = all ? available : metal === null ? [] : [metal]
  const deepest = [...log, ...assays].reduce((most, { to }) => Math.max(most, to), 0)
  return (
    <TilePane
      title="Log by depth"
      className="p-2"
      help={
        <>
          <p>
            Press the log, or use the arrow keys on it, to mark a depth here and in the 3D view. Scroll or pinch to zoom
            and drag to move.
          </p>
          <p className="mt-2">
            With all metals, each is drawn to its own highest sample, to show which rise together. Press a metal’s name
            to see it alone.
          </p>
          <p className="mt-2">
            The dashed line is where rock starts: the end of the overburden or casing logged from the surface.
          </p>
          <p className="mt-2">
            Best intervals are lengths along the hole, not true thickness. Up to {BRIDGE_M} m of lower rock can be
            included.
          </p>
        </>
      }
      actions={
        <>
          {available.length > 1 && (
            <ToggleChip active={all} onClick={() => setTogether(!all)} className="h-8 rounded-md">
              All metals
            </ToggleChip>
          )}
          {metal !== null && !all && (
            <StyledSelect
              aria-label="Metal"
              value={String(metal)}
              onChange={(event) => onMetal(Number(event.target.value))}
              className={`${SELECT} w-22 sm:w-36`}
            >
              {available.map((index) => (
                <option key={index} value={String(index)}>
                  {METALS[index].label}
                </option>
              ))}
            </StyledSelect>
          )}
        </>
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {log.length || assays.length ? (
            <LogStrip
              key={site.id}
              length={Math.max(1, site.length ?? 0, deepest)}
              deepest={deepest}
              log={log}
              rock={rock}
              matches={matches}
              id={site.id}
              rocks={rocks}
              pointing={pointing}
              tracks={shown.map((each) => ({ metal: each, samples: samplesOf(assays, each) }))}
              best={top}
              mark={mark}
              onMark={onMark}
              onMetal={(next) => {
                onMetal(next)
                setTogether(false)
              }}
            />
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              The database has this hole’s location and direction, with no log or assays.
            </p>
          )}
          {metal !== null && top.length > 0 && (
            <section aria-label="Best intervals" className="mt-2 border-t pt-2 text-xs">
              <div className="flex min-h-8 items-center justify-between gap-2">
                <h4 className="font-medium">
                  Best intervals
                  {best.length > SHOWN && (
                    <span className="ml-1 font-normal text-muted-foreground">
                      {SHOWN} of {best.length}
                    </span>
                  )}
                </h4>
                {offered.length > 1 ? (
                  <StyledSelect
                    aria-label="Lowest average grade"
                    value={String(cutoff)}
                    onChange={(event) => setCutoffs({ ...cutoffs, [metal]: Number(event.target.value) })}
                    className={`${SELECT} w-36`}
                  >
                    {offered.map((ppm) => (
                      <option key={ppm} value={String(ppm)}>
                        {formatGrade(metal, ppm)} or more
                      </option>
                    ))}
                  </StyledSelect>
                ) : (
                  <span className="text-muted-foreground">{formatGrade(metal, cutoff!)} or more</span>
                )}
              </div>
              <ul>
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
            </section>
          )}
          {log.length > 0 && metal === null && (
            <p className="mt-2 text-xs text-muted-foreground">No assays for these metals in the database.</p>
          )}
        </div>
      )}
    </TilePane>
  )
}
