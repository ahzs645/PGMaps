import { FigureMenu } from '@/components/FigureMenu'
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NullableNumberField, NumberField, SelectField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ForestCrownProfile } from '@/components/ui/forest-crown-profile'
import { downloadText } from '@/lib/download'
import {
  SECTION_TIP,
  sectionFigure,
  SectionPlot,
  type AxisInk,
  type AxisSpec,
  type Layer,
  type Rule,
} from '@/lib/section'
import type { Crown } from '@/lib/forestry/forestScene'
import {
  reviewQueue,
  reviewedCrown,
  reviewConflict,
  suggestOutline,
  type ReviewSite,
  type CrownProposal,
  type ReviewOutline,
} from '@/lib/forestry/crownReview'
import type { useCrownReview } from './use-crown-review'

type ReviewProps = {
  scan: ReviewSite
  other: CrownProposal[]
  baseline: Crown[]
  state: ReturnType<typeof useCrownReview>
  focus: (location: ReviewOutline, acrossDates: boolean) => void
}
const bearings = ['East', 'NE', 'North', 'NW', 'West', 'SW', 'South', 'SE']

const ACROSS: [number, number] = [-7.2, 7.2]
/** Half a metre apart, over the 7 m either side. */
const OFFSETS = Array.from({ length: 29 }, (_, i) => i / 2 - 7)
const STEM: Rule[] = [{ id: 'stem', x: 0, dash: [3, 3] }]
const SECTION_INSET = { top: 9, right: 4, bottom: 9, left: 38 }
const SECTION_INK: AxisInk = { grid: 'hsl(var(--border))' }

/** Measured slice through the draft and the nearest pre-existing stem. */
function Section({ points, outline, baseline }: { points: Int16Array; outline: ReviewOutline; baseline: Crown[] }) {
  const { x, y, height } = outline
  const nearest = baseline.reduce<Crown | undefined>(
    (best, t) => (!best || Math.hypot(t[0] - x, t[1] - y) < Math.hypot(best[0] - x, best[1] - y) ? t : best),
    undefined,
  )
  const angle = nearest ? Math.atan2(nearest[1] - y, nearest[0] - x) : 0
  const sample = useMemo(() => {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const dots: number[][] = []
    for (let i = 0; i < points.length; i += 4) {
      const dx = points[i] / 100 - x,
        dy = points[i + 1] / 100 - y,
        u = dx * c + dy * s
      if (Math.abs(u) <= 7 && Math.abs(dy * c - dx * s) <= 1.5 && points[i + 3] >= 50)
        dots.push([u, points[i + 3] / 100])
    }
    return dots
  }, [points, x, y, angle])
  const max =
    5 * Math.ceil(sample.reduce((peak, r) => Math.max(peak, r[1]), Math.max(15, Math.min(height ?? 0, 75))) / 5)
  const tops = useMemo(() => {
    const highest = new Map<number, number>()
    for (const [u, h] of sample) {
      const at = Math.round(u * 2) / 2
      highest.set(at, Math.max(highest.get(at) ?? 0, h))
    }
    return highest
  }, [sample])
  const sector = Math.round((angle * 4) / Math.PI) & 7
  const [behind, ahead] = [outline.radii[(sector + 4) % 8], outline.radii[sector]]
  const returns = useMemo<Layer>(
    () => ({
      kind: 'dots',
      name: 'Laser returns, 3 m slice',
      color: 'var(--returns)',
      print: '#0d9488',
      size: 1.4,
      points: sample.map(([x, y]) => ({ x, y, ...(y > 5 ? {} : { color: 'hsl(var(--muted-foreground))' }) })),
    }),
    [sample],
  )
  const layers = useMemo<Layer[]>(
    () => [
      returns,
      ...(height !== null && height > 5 && height <= 75
        ? [
            {
              kind: 'line',
              name: 'Proposed height and reach',
              color: '#f97316',
              size: 1.8,
              points: [
                { x: -behind, y: height * 0.55 },
                { x: 0, y: height },
                { x: ahead, y: height * 0.55 },
              ],
            } satisfies Layer,
          ]
        : []),
    ],
    [returns, height, behind, ahead],
  )
  const yAxis = useMemo<AxisSpec>(
    () => ({ grid: true, ticks: [0, max / 2, max].map((value) => ({ value, label: `${value} m` })) }),
    [max],
  )
  const words = (at: number) => {
    const top = tops.get(at)
    const place = at === 0 ? 'At the stem' : `${Math.abs(at)} m ${at > 0 ? 'toward' : 'away from'} the nearest crown`
    return [place, top === undefined ? 'No returns' : `Highest return ${top.toFixed(1)} m`]
  }
  return (
    <figure>
      <FigureMenu
        build={() =>
          sectionFigure({
            title: 'Section through the proposed stem',
            xLabel: 'Offset from the stem (m)',
            unit: 'Height (m)',
            layers,
          })
        }
        disabled={!sample.length}
      >
        <SectionPlot
          className="rounded-md bg-muted [--returns:theme(colors.teal.600)] dark:[--returns:theme(colors.teal.300)]"
          label="Three metre section through the proposed stem"
          layers={layers}
          rules={STEM}
          x={ACROSS}
          y={[0, max]}
          height={(width) => Math.round(Math.min(240, Math.max(120, width * 0.45)))}
          inset={SECTION_INSET}
          yAxis={yAxis}
          ink={SECTION_INK}
          stops={OFFSETS}
          readings={(at) => [{ y: tops.get(at) ?? null, color: 'var(--returns)' }]}
          describe={(at) =>
            at === null ? `Highest return ${Math.max(0, ...tops.values()).toFixed(1)} m` : words(at).join(': ')
          }
          tipClassName={SECTION_TIP}
          tip={(at) => words(at).map((line) => <p key={line}>{line}</p>)}
        />
      </FigureMenu>
      <figcaption className="text-muted-foreground">
        3 m slice toward the nearest crown · sampled dots. Orange shows the proposed height and reach.
      </figcaption>
    </figure>
  )
}

function Editor({
  item,
  scan,
  baseline,
  state,
  focus,
}: Omit<ReviewProps, 'other'> & { item: ReturnType<typeof reviewQueue>[number] }) {
  const { id, proposal: p, paired } = item
  const { decisions, decide, review } = state
  const choice = decisions[id]
  const [draft, edit] = useState(() =>
    choice?.status === 'accepted' ? choice.outline : suggestOutline(p, scan.points),
  )
  const tree = reviewedCrown(draft, scan.ground)
  const neighbors = review?.trees.filter((t) => t !== review.additions.get(id)) ?? baseline
  const conflict = tree && reviewConflict(tree, neighbors)
  const accepted = choice?.status === 'accepted'
  const limit = (Math.sqrt(scan.ground.length) - 1) / 2
  const outside = ![draft.x, draft.y].every((v) => v >= -limit && v < limit)
  const change = (key: 'x' | 'y' | 'height', value: number | null) => edit((current) => ({ ...current, [key]: value }))
  const save = () => {
    if (!tree || conflict) return
    decide(id, { status: 'accepted', outline: draft })
    focus(draft, false)
  }
  return (
    <>
      <p className="text-muted-foreground">
        {p.kind === 'top' ? (
          <>
            Seen with lower returns in {p.repeats}/10 resamples · {p.bands}/4 lower bands.
          </>
        ) : (
          <>
            {p.count} returns from 1–7 m · at least {p.bands}/6 bands per pulse group. A column needs a height from your
            review.
          </>
        )}{' '}
        {paired ? 'A nearby candidate occurs in both surveys.' : 'No reciprocal match in the other survey.'}
      </p>
      <Section points={scan.points} outline={draft} baseline={baseline} />
      {accepted && (
        <p className="font-medium">{review?.additions.get(id)?.[5]?.samples ?? 0} branch returns in the saved fit</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={outside} variant="outline" size="sm" onClick={() => focus(draft, false)}>
          View in 3D
        </Button>
        <Button disabled={outside} variant="outline" size="sm" onClick={() => focus(draft, true)}>
          Compare dates
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(['x', 'y', 'height'] as const).map((k, i) => (
          <NullableNumberField
            key={k}
            label={['East', 'North', 'Height'][i]}
            unit="m"
            aria-label={['Stem east', 'Stem north', 'Tree height'][i]}
            min={i === 2 ? 5.01 : -limit}
            max={i === 2 ? 75 : limit - 0.01}
            clampOn="never"
            step={0.01}
            value={draft[k]}
            onValueChange={(n) => {
              if (k === 'height' || n !== null) change(k, n)
            }}
          />
        ))}
      </div>
      <details>
        <summary className="cursor-pointer font-medium">Correct crown boundary</summary>
        {tree && <ForestCrownProfile draft tree={tree} circularWidth={tree[4]} />}
        <p className="my-1 text-muted-foreground">
          Reach in metres from the stem, north up. Check each radius before accepting.
        </p>
        <div className="grid grid-cols-4 gap-2">
          {bearings.map((b, i) => (
            <NumberField
              key={b}
              label={b}
              aria-label={b + ' radius'}
              min={0.5}
              max={6}
              step={0.1}
              value={draft.radii[i]}
              onValueChange={(v) => edit((cur) => ({ ...cur, radii: cur.radii.map((r, j) => (i === j ? v : r)) }))}
            />
          ))}
        </div>
      </details>
      {conflict && <p role="alert">An existing stem is within 1 m. Check the position.</p>}
      {!tree && (
        <p className="text-muted-foreground">
          Use a point on surveyed terrain, a height above 5 m up to 75 m and radii of 0.5–6 m.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!tree || !!conflict} onClick={save}>
          {accepted ? 'Save correction' : 'Accept tree'}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={choice?.status === 'rejected'}
          onClick={() => decide(id, { status: 'rejected' })}
        >
          Reject
        </Button>
        {choice && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              decide(id, undefined)
              edit(suggestOutline(p, scan.points))
            }}
          >
            Undo decision
          </Button>
        )}
      </div>
    </>
  )
}

export function ForestCrownReview(props: ReviewProps) {
  const { scan, other, state } = props
  const { id, decisions, temporary } = state
  const rows = useMemo(() => reviewQueue(scan.proposals, other), [scan.proposals, other])
  const [kind, setKind] = useState<CrownProposal['kind']>('top')
  const [selected, select] = useState('')
  const options = rows.filter((r) => r.proposal.kind === kind)
  const index = Math.max(
    0,
    options.findIndex((o) => o.id === selected),
  )
  const item = options[index]
  const approved = state.review?.additions.size ?? 0
  const rejected = Object.values(decisions).filter((d) => d.status === 'rejected').length
  return (
    <div className="space-y-2 text-xs leading-relaxed">
      <SegmentedControl
        size="sm"
        label="Review evidence"
        value={kind}
        onChange={setKind}
        options={(['top', 'column'] as const).map((value) => ({
          value,
          label:
            (value === 'top' ? 'Extra tops' : 'Low columns') +
            ' · ' +
            rows.filter((r) => r.proposal.kind === value).length,
        }))}
      />
      {item ? (
        <>
          <p>
            {options.filter((r) => r.priority).length} repeat locations first · {index + 1} of {options.length}
          </p>
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              disabled={!index}
              aria-label="Previous candidate"
              onClick={() => select(options[index - 1].id)}
            >
              <ChevronLeft />
            </Button>
            <div className="min-w-0 flex-1">
              <SelectField hideLabel label="Review candidate" value={item.id} onChange={(e) => select(e.target.value)}>
                {options.map(({ proposal: p, id, priority }, i) => (
                  <option key={id} value={id}>
                    {i + 1} · {p.x} E, {p.y} N · {decisions[id]?.status ?? (priority ? 'repeat' : 'open')}
                  </option>
                ))}
              </SelectField>
            </div>
            <Button
              size="icon"
              variant="ghost"
              disabled={index === options.length - 1}
              aria-label="Next candidate"
              onClick={() => select(options[index + 1].id)}
            >
              <ChevronRight />
            </Button>
          </div>
          <Editor {...props} key={item.id} item={item} />
        </>
      ) : (
        <p>No candidates for this survey.</p>
      )}
      <div className="flex items-center justify-between gap-2 border-t pt-2">
        <p role="status">
          {approved} accepted · {rejected} rejected
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={!Object.keys(decisions).length}
          onClick={() =>
            downloadText(
              JSON.stringify({ version: 1, survey: id, decisions }, null, 2),
              'crown-review-' + id + '.json',
              'application/json',
            )
          }
        >
          Export review
        </Button>
      </div>
      <p className="text-muted-foreground">
        {temporary ? 'Storage unavailable. Export before leaving.' : 'Saved in this browser only.'} Accepted trees
        appear in Reviewed crowns for this survey. Field validation is still needed.
      </p>
    </div>
  )
}
