import { Minus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import { ToolSection, ToolDisclosure } from '@/components/ui/tool-section'
import { TextButton } from '@/components/ui/text-button'
import type { Period } from '../../forest-patches/analysis'
import { explainPatches } from '../../forest-patches/explanation'
import { bins, movementTowardTarget, table } from '../../forest-patches/project'
import { CLASS_COLOURS, CLASS_NAMES } from '../colors'
import { ArchivedChecks } from '../ArchivedChecks'
import { BoardCheckSection } from '../BoardCheckSection'
import { FieldPriorities } from '../FieldPriorities'
import { OldForestSection } from '../OldForestSection'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { MethodEditor } from '../patchMethods/MethodEditor'
import { ImpactEditor } from '../patchMethods/ImpactEditor'
import type { PatchMethods, CompareMode } from '../patchMethods/usePatchMethods'
import { PatchExplanation } from '../PatchExplanation'
import { CalculationFormula, CalculationTable } from '@/components/ui/calculation-results'
import { NumberField } from '@/components/ui/form-field'
import { publishedUnit, type PublishedUnit } from '../observations'
import {
  DEFAULT_INDEX_WEIGHTS,
  INDEX_INDICATORS,
  indexFormula,
  MAX_INDEX_WEIGHT,
  planningIndex,
  type IndexWeights,
} from '../planningIndex'
import { footprintName, orderBoundaryInfo, periodYears } from '../plan'
import { scheduleProject, type PlanAnalysis } from '../planAnalysis'
import { closerThan, gapHa, gapWords, uncutSchedule, wholeUnit } from '../targetReading'
import { shownResult } from '../usePlanAnalysis'
import { cn } from '@/lib/utils'
import type { StepProps } from './types'

const pct = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

/** A gap from a target in few characters, for a table whose help says what plus and minus are. */
const signed = (ha: number | null) => {
  const n = Math.round(ha ?? 0)
  return n ? (n > 0 ? '+' : '−') + whole.format(Math.abs(n)) : 'on target'
}

const raw = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

/** Index Lab's way of ranking options, over the schedules; labelled as a planning aid throughout. */
function PlanningIndexSection({ plan, edit, result }: Pick<StepProps, 'plan' | 'edit'> & { result: PlanAnalysis }) {
  const weights: IndexWeights = { ...DEFAULT_INDEX_WEIGHTS, ...plan.indexWeights }
  const { rows, leftOut } = planningIndex(plan, result, weights)
  const names = Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))
  return (
    <ToolSection
      title="Planning index"
      help="Ranks the schedules on measured indicators, each scaled from the worst schedule (0) to the best (1), weighted and averaged. It is for weighing options, as Index Lab weighs places."
      summary="A planning aid, not a legal test"
    >
      <InlineAlert tone="warning" title="Not a legal test">
        The order sets a trend toward each class’s target and no score. This index never feeds the review, a D.5 pathway
        or a finding.
      </InlineAlert>
      <div className="grid grid-cols-2 gap-2">
        {INDEX_INDICATORS.map((ind) => (
          <NumberField
            key={ind.id}
            label={`${ind.label} (${ind.better} is better)`}
            description={ind.explain}
            value={weights[ind.id]}
            min={0}
            max={MAX_INDEX_WEIGHT}
            step={1}
            updateOn="commit"
            onValueChange={(w) => edit((p) => ({ ...p, indexWeights: { ...weights, [ind.id]: w } }))}
          />
        ))}
      </div>
      <CalculationFormula expression={indexFormula(weights, leftOut)} />
      <div data-testid="block-planning-index">
        <CalculationTable
          caption="Schedules ranked by the planning index · raw value (scaled 0–1)"
          rows={rows}
          rowKey={(r) => r.schedule}
          columns={[
            { label: 'Schedule', render: (r) => names[r.schedule] },
            { label: 'Index', render: (r) => (r.score === null ? null : raw.format(r.score)) },
            ...INDEX_INDICATORS.map((ind, i) => ({
              label: `${ind.label} (${ind.unit})`,
              render: (r: (typeof rows)[number]) => {
                const part = r.parts[i]
                return part.raw === null
                  ? null
                  : `${raw.format(part.raw)}${part.scaled === null ? '' : ` (${part.scaled.toFixed(2)})`}`
              },
            })),
          ]}
        />
      </div>
      {leftOut.length > 0 && (
        <p className="text-2xs text-muted-foreground">
          Left out:{' '}
          {INDEX_INDICATORS.filter((ind) => leftOut.includes(ind.id))
            .map((ind) => ind.label.toLowerCase())
            .join(', ')}
          .{' '}
          {wholeUnit(plan)
            ? 'A schedule has no value for it.'
            : 'The targets are for the whole unit, and only some of its openings are loaded.'}
        </p>
      )}
    </ToolSection>
  )
}

/** The Board's 2015 and 2018 shares for the reporting unit, with what changed between them. */
function PublishedFigures({ unit, plan }: { unit: PublishedUnit; plan: StepProps['plan'] }) {
  return (
    <ToolSection
      title="Published 2015 and 2018"
      help="The Forest Practices Board's measured distributions for this district and sub-unit. They came from other inventories; the 2018 interim analysis used the revised 2017 guidance, so the change between them mixes the landscape's change with the method's. Comparability is unconfirmed."
      summary={unit.source.label}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-xs" data-testid="block-planning-published">
          <thead>
            <tr className="text-left">
              <th className="py-1 pr-2 font-medium">Patch size</th>
              <th className="py-1 pr-2 font-medium">Target</th>
              {unit.observations.map((o) => (
                <th key={o.year} className="py-1 pr-2 font-medium">
                  {o.year}
                </th>
              ))}
              {unit.movement && <th className="py-1 pr-2 font-medium">2015 → 2018</th>}
            </tr>
          </thead>
          <tbody>
            {table.labels.map((label, b) => (
              <tr key={label} className="border-t">
                <th scope="row" className="py-1 pr-2 text-left font-normal">
                  {label}
                </th>
                <td className="py-1 pr-2">{pct.format(unit.target[b])}%</td>
                {unit.observations.map((o) => (
                  <td key={o.year} className="py-1 pr-2">
                    {pct.format(o.shares[b])}%
                  </td>
                ))}
                {unit.movement && (
                  <td className="py-1 pr-2">
                    <Movement
                      before={unit.observations[0].shares[b]}
                      after={unit.observations[1].shares[b]}
                      target={unit.target[b]}
                    />
                    <span className="text-muted-foreground"> {pct.format(Math.abs(unit.movement[b] ?? 0))} pts</span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="text-2xs text-muted-foreground">
        {unit.observations.map((o) => (
          <li key={o.year}>
            {o.year}: {o.method}
          </li>
        ))}
      </ul>
      <a className="text-2xs underline" href={unit.source.url} target="_blank" rel="noreferrer">
        {unit.source.label}
      </a>
      <ArchivedChecks key={unit.district + unit.ndu} unit={unit} />
      <ToolDisclosure label="Check the method against these figures">
        <BoardCheckSection plan={plan} />
      </ToolDisclosure>
    </ToolSection>
  )
}

/** The engine's own result shape for one schedule, so its explanation tools read it unchanged. */
export function asEngineAnalysis(result: PlanAnalysis, schedule: string) {
  const run = result.runs.find((r) => r.schedule === schedule)!
  return {
    timeline: run.periods,
    patchMap: {
      type: 'FeatureCollection' as const,
      features: result.shown.schedule === schedule ? result.shown.patches : [],
    },
  }
}

function Movement({ before, after, target }: { before: number | null; after: number | null; target: number }) {
  const moved = movementTowardTarget(before, after, target)
  if (moved === null) return <span className="text-muted-foreground">—</span>
  if (Math.abs(moved) < 0.05) return <Minus className="inline size-3 text-muted-foreground" aria-label="no change" />
  return <span className={moved > 0 ? undefined : 'text-warning'}>{moved > 0 ? 'closer' : 'farther'}</span>
}

/** Step 4: the schedules side by side at the year on the map, and the tools that explain a figure. */
export function CompareStep({
  methods,
  comparison,
  setComparison,
  inlineResults,
  ...props
}: StepProps & {
  methods: PatchMethods
  comparison: CompareMode
  setComparison: (mode: CompareMode) => void
  inlineResults: boolean
}) {
  const warning = orderBoundaryInfo(props.plan.area)?.warning
  return (
    <>
      {warning && (
        <InlineAlert className="mx-3 mt-2" tone="warning">
          {warning}
        </InlineAlert>
      )}
      <div className="px-3 py-2">
        <SegmentedControl
          label="Compare"
          value={comparison}
          size="sm"
          options={[
            { value: 'schedules', label: 'Schedules' },
            { value: 'impact', label: 'Block impact' },
          ]}
          onChange={setComparison}
        />
      </div>
      <div hidden={comparison !== 'schedules'} className="space-y-1">
        <CompareSchedules {...props} onImpact={() => setComparison('impact')} />
        <div className="border-t border-border/60 px-3 py-2">
          <Button size="xs" variant="ghost" className="-ml-2" onClick={() => setComparison('methods')}>
            Test a different joining distance
          </Button>
        </div>
      </div>
      {comparison === 'impact' && methods.impact && (
        <ImpactEditor methods={methods} inline={inlineResults} {...props} />
      )}
      <div hidden={comparison !== 'methods'}>
        {!methods.impact && <MethodEditor methods={methods} inline={inlineResults} />}
      </div>
    </>
  )
}

/** One schedule's young forest as a bar: its length against the schedule with the most, split by patch size. */
function SizeMix({ period, most, lit }: { period: Period; most: number; lit: number | null }) {
  return (
    <div className="flex h-1.5 gap-0.5" style={{ width: `${most > 0 ? (period.totalHa / most) * 100 : 0}%` }}>
      {period.classes.map(
        (c, b) =>
          c.ha > 0 && (
            <span
              key={c.bin}
              className={cn('min-w-0.5 rounded-full', lit !== null && lit !== b && 'opacity-25')}
              style={{ flex: `${c.ha} 0 0`, background: CLASS_COLOURS[bins[b]] }}
            />
          ),
      )}
    </div>
  )
}

function CompareSchedules({
  onImpact,
  plan,
  edit,
  analysis,
  shown,
  setShown,
  sizeClass,
  setSizeClass,
  oldForestMapOn,
  setOldForestMapOn,
}: StepProps & { onImpact: () => void }) {
  const result = shownResult(analysis)
  const years = periodYears(plan.area.startYear)
  const names = Object.fromEntries(plan.schedules.map((s) => [s.id, s.name]))
  const nameOf = (id: string) => footprintName(plan, id)
  const published = publishedUnit(plan.area.district, plan.area.ndu)
  const project = scheduleProject(plan, shown.schedule)
  const engine =
    result && result.shown.schedule === shown.schedule && result.shown.year === shown.year
      ? asEngineAnalysis(result, shown.schedule)
      : undefined
  const explanation = engine ? explainPatches(engine, shown.year, 'proposed') : undefined
  if (analysis.status === 'not-ready')
    return <InlineAlert tone="info">{analysis.reason} The comparison needs the reporting unit (step 1).</InlineAlert>
  if (analysis.status === 'failed') return <InlineAlert tone="error">{analysis.error}</InlineAlert>
  if (!result) return <InlineAlert loading>Calculating the young-forest patches…</InlineAlert>
  const index = years.indexOf(shown.year)
  const unit = wholeUnit(plan)
  const uncut = uncutSchedule(plan)
  const without = uncut && result.runs.find((r) => r.schedule === uncut.id)?.periods[index]
  const most = Math.max(...result.runs.map((r) => r.periods[index].totalHa))
  const between = result.runs.map((r) => Math.round(r.periods[index].unclassifiedHa))
  const [least, greatest] = [Math.min(...between), Math.max(...between)]
  return (
    <>
      <ToolSection
        title={`All schedules in ${shown.year}`}
        help={
          <>
            <span className="block">
              Hectares of young forest, aged 0–20, in each patch size. The bar is the same split, its length against the
              schedule with the most. Press a size to light its patches on the map, or a schedule to show it there.
            </span>
            <span className="mt-1.5 block">
              {unit
                ? 'Plus and minus are hectares over and under the size’s target share of that schedule’s young forest. The order asks for a trend toward the targets, not a pass in any one year.'
                : 'The order’s targets are for the whole reporting unit, so they are not compared with only some of its openings.'}
            </span>
            {uncut && (
              <span className="mt-1.5 block">
                {unit
                  ? `Closer and farther compare each share with ${uncut.name} in the same year.`
                  : `More and less are against ${uncut.name} in the same year.`}
              </span>
            )}
          </>
        }
        summary={`${result.runs.length} schedules`}
        defaultOpen
      >
        {analysis.status === 'running' && <InlineAlert loading>Recalculating…</InlineAlert>}
        <table className="w-full table-fixed text-xs tabular-nums" data-testid="block-planning-compare">
          <thead>
            <tr className="align-top">
              <th className="w-[26%] py-1 pr-2 text-left font-medium">Young ha</th>
              {table.labels.map((label, b) => (
                <th key={label} className="py-1 pl-1 text-right font-medium">
                  <TextButton
                    tone="muted"
                    aria-pressed={sizeClass === b}
                    aria-label={`${CLASS_NAMES[b]}, ${label}`}
                    title={`${label}. ${sizeClass === b ? 'Show every patch size' : 'Light these patches on the map'}`}
                    className="-mx-1 gap-1 px-1 whitespace-nowrap text-foreground aria-pressed:bg-muted"
                    onClick={() => setSizeClass(sizeClass === b ? null : b)}
                  >
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: CLASS_COLOURS[bins[b]] }}
                    />
                    {/* The full name wraps in a narrow panel, and then no two dots line up. */}
                    {b === 3 ? 'X-large' : CLASS_NAMES[b]}
                  </TextButton>
                  {unit && (
                    <span className="block text-2xs font-normal text-muted-foreground">
                      target {pct.format(result.runs[0].periods[index].classes[b].target)}%
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.runs.map((run) => {
              const now = run.periods[index]
              return [
                <tr key={run.schedule} className="border-t align-top">
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                    <TextButton
                      tone="muted"
                      className="text-left text-foreground aria-pressed:font-medium"
                      aria-pressed={run.schedule === shown.schedule}
                      title="Show this schedule on the map"
                      onClick={() => setShown({ schedule: run.schedule })}
                    >
                      {names[run.schedule]}
                    </TextButton>
                    <span className="block text-2xs text-muted-foreground">{whole.format(now.totalHa)} ha</span>
                  </th>
                  {now.classes.map((c, b) => {
                    const change = without && run.schedule !== uncut.id ? c.ha - without.classes[b].ha : 0
                    const closer = unit && without && run.schedule !== uncut.id ? closerThan(without, now, b) : null
                    return (
                      <td key={c.bin} className="py-1.5 pl-1 text-right">
                        {whole.format(c.ha)}
                        {unit && now.totalHa > 0 && (
                          <span className="block whitespace-nowrap text-2xs" title={gapWords(gapHa(now, b))}>
                            {signed(gapHa(now, b))}
                          </span>
                        )}
                        {closer !== null && Math.abs(closer) >= 0.05 && (
                          <span className={cn('block text-2xs', closer > 0 ? 'text-muted-foreground' : 'text-warning')}>
                            {closer > 0 ? 'closer' : 'farther'}
                          </span>
                        )}
                        {!unit && Math.abs(change) >= 0.5 && (
                          <span className="block text-2xs text-muted-foreground">
                            {whole.format(Math.abs(change))} {change > 0 ? 'more' : 'less'}
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>,
                <tr key={run.schedule + ' mix'} aria-hidden>
                  <td colSpan={now.classes.length + 1} className="pb-2">
                    <SizeMix period={now} most={most} lit={sizeClass} />
                  </td>
                </tr>,
              ]
            })}
          </tbody>
        </table>
        {greatest > 0 && (
          <p className="text-2xs text-muted-foreground" data-testid="block-planning-between-sizes">
            {least === greatest
              ? `${whole.format(greatest)} ha more`
              : `${whole.format(least)} to ${whole.format(greatest)} ha more`}{' '}
            is in patches between two sizes, so in none of them.
          </p>
        )}
      </ToolSection>

      {published && <PublishedFigures unit={published} plan={plan} />}

      <OldForestSection
        plan={plan}
        edit={edit}
        shown={shown}
        oldForestMapOn={oldForestMapOn}
        setOldForestMapOn={setOldForestMapOn}
      />

      {unit && <PlanningIndexSection plan={plan} edit={edit} result={result} />}

      <ToolSection
        title="Explain a figure"
        help="Which footprints make each patch, and how much a wrong disturbance date could change the result."
        summary={`${names[shown.schedule]} · ${shown.year}`}
      >
        <SelectField
          label="Schedule to explain"
          value={shown.schedule}
          onValueChange={(schedule) => setShown({ schedule })}
        >
          {plan.schedules.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <Button size="sm" variant="outline" onClick={onImpact}>
          Compare with and without one block
        </Button>
        {explanation ? (
          <>
            <PatchExplanation
              key={shown.schedule + shown.year}
              project={project}
              explanation={explanation}
              year={shown.year}
              scenario="proposed"
              onComparison={() => {}}
              nameOf={nameOf}
              unit={unit}
            />
            <ToolDisclosure label="Field measurement priorities">
              <FieldPriorities
                key={shown.schedule + shown.year + 'priorities'}
                project={project}
                year={shown.year}
                scenario="proposed"
                onResult={() => {}}
                nameOf={nameOf}
              />
            </ToolDisclosure>
          </>
        ) : (
          <InlineAlert loading>Calculating the patches on the map…</InlineAlert>
        )}
      </ToolSection>
    </>
  )
}
