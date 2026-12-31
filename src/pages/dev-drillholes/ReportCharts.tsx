import { useEffect, useMemo, useRef, useState } from 'react'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import { classLabels, metalToShow, NOT_DETECTED } from '@/lib/drillholes/grades'
import { GROUPS, METALS, type HoleData, type Site } from '@/lib/drillholes/sites'
import { gradeByRock, pairsOf, rankCorrelation, type Pair } from '@/lib/drillholes/summary'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { gradeColors, type Theme } from './paints'

const SELECT = 'h-8 rounded-md border bg-background px-2 text-xs'
const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const share = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 1 })
const plain = new Intl.NumberFormat('en-CA', { maximumSignificantDigits: 3 })
/** Fewer samples than this can line up by chance. */
const LEAST_PAIRS = 20

type Hole = HoleData & { site: Site }

/** One metal through all of a report's holes: which rock carries it, and which metal comes with it. */
export function ReportCharts({
  holes,
  metal: chosen,
  onMetal,
  selected,
  onPick,
}: {
  holes: readonly Hole[]
  metal: number | null
  onMetal: (metal: number) => void
  selected: string
  onPick: (id: string, depth: number) => void
}) {
  const theme = useTheme().resolvedTheme === 'dark' ? 'dark' : 'light'
  const available = useMemo(
    () =>
      METALS.map((_, metal) => metal).filter((metal) =>
        holes.some(({ assays }) => assays.some(({ values }) => values[metal] !== null)),
      ),
    [holes],
  )
  const [against, setAgainst] = useState<number | null>(null)
  const metal = metalToShow(chosen, available)
  const others = available.filter((each) => each !== metal)
  const other = against !== null && others.includes(against) ? against : others[0]
  return (
    <TilePane
      title="Report charts"
      className="p-2"
      help="Every hole in the report together. Press a dot to open the hole and depth it came from."
      actions={
        metal !== null && <MetalSelect label="Charted metal" metals={available} value={metal} onChange={onMetal} />
      }
    >
      {() =>
        metal === null ? (
          <p className="text-sm text-muted-foreground">No hole in this report has assays for these metals.</p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto text-xs">
            <RockChart holes={holes} metal={metal} theme={theme} />
            {other !== undefined && (
              <section aria-label="Two metals">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{METALS[metal].label} against</h3>
                  <MetalSelect label="Second metal" metals={others} value={other} onChange={setAgainst} />
                </div>
                <PairChart holes={holes} x={metal} y={other} selected={selected} theme={theme} onPick={onPick} />
              </section>
            )}
          </div>
        )
      }
    </TilePane>
  )
}

function MetalSelect({
  label,
  metals,
  value,
  onChange,
}: {
  label: string
  metals: readonly number[]
  value: number
  onChange: (metal: number) => void
}) {
  return (
    <StyledSelect
      aria-label={label}
      value={String(value)}
      onChange={(event) => onChange(Number(event.target.value))}
      className={`${SELECT} w-36`}
    >
      {metals.map((metal) => (
        <option key={metal} value={String(metal)}>
          {METALS[metal].label}
        </option>
      ))}
    </StyledSelect>
  )
}

function RockChart({ holes, metal, theme }: { holes: readonly Hole[]; metal: number; theme: Theme }) {
  const rocks = useMemo(() => gradeByRock(holes, metal), [holes, metal])
  const labels = [NOT_DETECTED, ...classLabels(metal)]
  const colors = gradeColors(theme)
  return (
    <section aria-label="Grade by rock type">
      <h3 className="text-sm font-semibold">{METALS[metal].label} by rock type</h3>
      <p className="text-muted-foreground">Share of the length assayed in each rock</p>
      {rocks.length ? (
        <>
          <ul className="mt-2 space-y-2">
            {rocks.map(({ group, metres, classes }) => (
              <li key={group}>
                <div className="flex justify-between gap-2">
                  <span>{GROUPS[group].label}</span>
                  <span className="tabular-nums text-muted-foreground">{whole.format(metres)} m assayed</span>
                </div>
                <div className="mt-0.5 flex h-4 gap-px overflow-hidden rounded-sm">
                  {classes.map(
                    (length, index) =>
                      length > 0 && (
                        <div
                          key={index}
                          style={{ flexGrow: length, flexBasis: 0, background: colors[index] }}
                          title={`${labels[index]}: ${share.format(length / metres)}, ${whole.format(length)} m`}
                        />
                      ),
                  )}
                </div>
              </li>
            ))}
          </ul>
          <ul aria-label="Grades" className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            {labels.map((label, index) => (
              <li key={label} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm" style={{ background: colors[index] }} aria-hidden />
                {label}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">
            Only rock someone chose to assay is counted, so a rock with little assayed says little.
          </p>
        </>
      ) : (
        <p className="mt-2 text-muted-foreground">No assayed depth in this report has its rock logged.</p>
      )}
    </section>
  )
}

const PLOT = { height: 260, left: 50, right: 24, top: 8, bottom: 34, none: 14 }
const DOT = '#0e7490'
const DOT_DARK = '#22d3ee'
const CHOSEN = '#e11d48'
const PRESS_PX = 12

/** Where a value sits: tenfold steps, with "not detected" on a strip of its own before the scale starts. */
function scale(values: readonly number[], start: number, end: number, none: number) {
  const found = values.filter((value) => value > 0)
  const low = Math.floor(Math.log10(found.reduce((least, value) => Math.min(least, value), Infinity)))
  const high = Math.max(low + 1, Math.ceil(Math.log10(found.reduce((most, value) => Math.max(most, value), 0))))
  const inner = start + Math.sign(end - start) * none
  const at = (value: number) => (value > 0 ? inner + ((Math.log10(value) - low) / (high - low)) * (end - inner) : start)
  return { at, ticks: found.length ? Array.from({ length: high - low + 1 }, (_, step) => 10 ** (low + step)) : [] }
}

function PairChart({
  holes,
  x,
  y,
  selected,
  theme,
  onPick,
}: {
  holes: readonly Hole[]
  x: number
  y: number
  selected: string
  theme: Theme
  onPick: (id: string, depth: number) => void
}) {
  const pairs = useMemo(() => pairsOf(holes, x, y), [holes, x, y])
  const correlation = useMemo(() => (pairs.length < LEAST_PAIRS ? null : rankCorrelation(pairs)), [pairs])
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width } = useElementSize(box)
  const across = useMemo(
    () =>
      scale(
        pairs.map((pair) => pair.x),
        PLOT.left,
        Math.max(PLOT.left + 60, width - PLOT.right),
        PLOT.none,
      ),
    [pairs, width],
  )
  const up = useMemo(
    () =>
      scale(
        pairs.map((pair) => pair.y),
        PLOT.height - PLOT.bottom,
        PLOT.top,
        PLOT.none,
      ),
    [pairs],
  )
  useEffect(() => {
    const element = canvas.current
    const pen = element?.getContext('2d')
    if (!element || !pen || !width) return
    const density = window.devicePixelRatio || 1
    element.width = width * density
    element.height = PLOT.height * density
    pen.scale(density, density)
    const mine = (pair: Pair) => holes[pair.hole].site.id === selected
    const dots = (some: readonly Pair[], color: string, alpha: number, radius: number) => {
      pen.fillStyle = color
      pen.globalAlpha = alpha
      for (const pair of some) {
        pen.beginPath()
        pen.arc(across.at(pair.x), up.at(pair.y), radius, 0, Math.PI * 2)
        pen.fill()
      }
    }
    dots(
      pairs.filter((pair) => !mine(pair)),
      theme === 'dark' ? DOT_DARK : DOT,
      0.35,
      1.8,
    )
    dots(pairs.filter(mine), CHOSEN, 0.8, 2.4)
  }, [pairs, holes, selected, theme, width, across, up])

  const press = (event: React.MouseEvent<HTMLDivElement>) => {
    const area = event.currentTarget.getBoundingClientRect()
    const at = [event.clientX - area.left, event.clientY - area.top]
    let nearest: Pair | null = null
    let closest = PRESS_PX
    for (const pair of pairs) {
      const away = Math.hypot(across.at(pair.x) - at[0], up.at(pair.y) - at[1])
      if (away < closest) [nearest, closest] = [pair, away]
    }
    if (nearest) onPick(holes[nearest.hole].site.id, nearest.depth)
  }
  const bottom = PLOT.height - PLOT.bottom
  return (
    <>
      <div
        ref={box}
        onClick={press}
        role="img"
        aria-label={`${METALS[y].label} against ${METALS[x].label.toLowerCase()}, ${pairs.length} samples`}
        className="relative mt-2 cursor-pointer overflow-hidden"
        style={{ height: PLOT.height }}
      >
        <svg className="absolute inset-0 size-full text-muted-foreground" aria-hidden>
          {up.ticks.map((tick) => (
            <g key={tick}>
              <line x1={PLOT.left} x2="100%" y1={up.at(tick)} y2={up.at(tick)} className="stroke-border" />
              <text x={PLOT.left - 6} y={up.at(tick)} dy="0.32em" textAnchor="end" className="fill-current text-2xs">
                {plain.format(tick)}
              </text>
            </g>
          ))}
          {across.ticks.map((tick) => (
            <g key={tick}>
              <line x1={across.at(tick)} x2={across.at(tick)} y1={PLOT.top} y2={bottom} className="stroke-border" />
              <text x={across.at(tick)} y={bottom + 14} textAnchor="middle" className="fill-current text-2xs">
                {plain.format(tick)}
              </text>
            </g>
          ))}
          <text x={PLOT.left} y={PLOT.height - 4} className="fill-current text-2xs">
            {METALS[x].label} across, {METALS[y].label.toLowerCase()} up, in ppm
          </text>
        </svg>
        <canvas ref={canvas} className="absolute inset-0 size-full" />
      </div>
      <p className="mt-1">{describe(correlation, x, y)}</p>
      <p className="mt-1 text-muted-foreground">
        {whole.format(pairs.length)} samples; this hole’s are red. Dots on the left or bottom edge are not detected.
      </p>
    </>
  )
}

const STRONG = 0.6
const SOME = 0.3
function describe(correlation: number | null, x: number, y: number): string {
  if (correlation === null) return 'Too few samples, or too little variation, to say whether they rise together.'
  const pair = `${METALS[x].label} and ${METALS[y].label.toLowerCase()}`
  const size = Math.abs(correlation)
  const how =
    size < SOME
      ? 'have little to do with each other'
      : `${size >= STRONG ? 'mostly' : 'sometimes'} ${correlation > 0 ? 'rise together' : 'go opposite ways'}`
  return `${pair} ${how} here (rank correlation ${correlation.toFixed(2)}).`
}
