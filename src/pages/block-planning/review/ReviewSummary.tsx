import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import type { ReachState } from '@/lib/legal/groundInstruments'
import type { CaseReading } from '@/lib/legal/review/caseReading'
import { askedAs } from '@/lib/legal/review/questionWording'
import { splitQuestion } from '@/lib/legal/review/worklist'
import { ha, harvestReach, reachRows } from '../ground/reachRows'
import { stageText, useGroundRead } from '../ground/useGroundRead'
import type { Block, Plan } from '../plan'
import type { ReviewSection } from '../steps/types'

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** What an instrument can do to a harvest, in a planner's words. */
const REACH: Record<Exclude<ReachState, 'no-reach'>, { word: string; tone: BadgeTone }> = {
  governs: { word: 'Controls harvest', tone: 'warning' },
  conditions: { word: 'Sets conditions', tone: 'info' },
  unknown: { word: 'Ask for terms', tone: 'neutral' },
}

/** How many of the ground's findings the summary lists before sending the reader to *Land*. */
const SHOWN = 5

/** One part of the review: where it stands, and the way in. */
function Row({
  title,
  detail,
  badge,
  onOpen,
  testId,
}: {
  title: string
  detail: ReactNode
  badge?: ReactNode
  onOpen: () => void
  testId: string
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        data-testid={testId}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-foreground">{title}</span>
          <span className="block text-xs text-muted-foreground">{detail}</span>
        </span>
        {badge}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  )
}

/** Where a case stands, in one line: what is raised, then what is left to answer. Never that a block complies. */
function standing({ problem, list: { counts } }: CaseReading): string {
  if (problem) return 'Could not be evaluated'
  return [
    counts.raised ? `${plural(counts.raised, 'rule')} raised to check` : '',
    counts.questions
      ? `${plural(counts.questions, 'question')} to answer`
      : counts.openRules
        ? `${plural(counts.openRules, 'rule waits', 'rules wait')} on a measurement`
        : 'No question left',
    counts.notAssessed ? `${plural(counts.notAssessed, 'rule')} not assessed on this date` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Step 5's first view: what the land read shows that can reach the harvest, then one line for each
 * part of the review with the way into it. Every count is the part's own (`readCase`, the crossings'
 * roll-up, `blockGaps`), and a part not read says so. It decides nothing.
 */
export function ReviewSummary({
  plan,
  block,
  schedule,
  reading,
  landscape,
  streams,
  records,
  fsp,
  open,
}: {
  plan: Plan
  block: Block
  schedule: string
  reading: CaseReading
  landscape: CaseReading
  streams: string
  records: string
  fsp: string
  open: (section: ReviewSection) => void
}) {
  const ground = useGroundRead(plan, block, schedule)
  const { read, state } = ground
  const found = harvestReach(reachRows(read))
  // The plan units covering the block are the FSP row's subject, so they come after what is on the land itself.
  const ofPlan = (row: (typeof found.bearing)[number]) => row.instrument.id.startsWith('fsp-')
  const bearing = [...found.bearing.filter((r) => !ofPlan(r)), ...found.bearing.filter(ofPlan)]
  const { others } = found
  const failed = (read?.instruments ?? []).filter((r) => r.status !== 'read').length
  const { counts } = reading.list
  const next = reading.list.open[0]?.questions[0]
  return (
    <div data-testid="block-planning-review-summary">
      <section className="space-y-2 px-3 py-3" aria-label="What the map shows on this block">
        <h3 className="flex items-center gap-1 text-sm font-semibold">
          On this block
          <InfoTip label="About what is on this block">
            What DataBC maps on the block that can reach a harvest, the strongest first. A screen, never a legal
            determination: it answers no question, and something not mapped can still apply. Land lists everything
            found, with the provision each answer rests on.
          </InfoTip>
        </h3>
        {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
        {ground.problem && <InlineAlert tone="warning">{ground.problem}</InlineAlert>}
        {read && bearing.length > 0 && (
          <ul className="space-y-1.5" data-testid="summary-ground">
            {bearing.slice(0, SHOWN).map((row) => {
              const { harvest } = row.reach
              const { word, tone } = REACH[harvest.state as keyof typeof REACH]
              return (
                <li key={row.key} className="flex items-start gap-2 text-xs">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 font-medium">
                      <span className="min-w-0">{row.title}</span>
                      <InfoTip label={`What ${row.title} says about harvest`} bubbleClassName="w-80">
                        {harvest.note}
                      </InfoTip>
                    </span>
                    <span className="block text-muted-foreground">
                      {row.share === null
                        ? row.sub
                        : `${row.share < 0.1 ? '<0.1' : row.share.toFixed(row.share > 99.9 ? 0 : 1)}% of the block`}
                    </span>
                  </span>
                  <Badge tone={tone} size="sm" className="mt-0.5 shrink-0">
                    {word}
                  </Badge>
                </li>
              )
            })}
          </ul>
        )}
        {read && !bearing.length && (
          <p className="text-xs text-muted-foreground">
            Nothing read reaches a harvest on this block{failed ? ', but some layers were not read' : ''}. That is what
            the layers hold, not evidence that nothing applies.
          </p>
        )}
        {read && failed > 0 && bearing.length > 0 && (
          <p className="text-xs text-warning">{plural(failed, 'layer')} not read in full. Land says which.</p>
        )}
        {state.status === 'reading' ? (
          <div className="flex items-center gap-2">
            <InlineAlert loading>{stageText(state.stage)}</InlineAlert>
            <Button size="sm" variant="outline" onClick={ground.cancel}>
              Cancel
            </Button>
          </div>
        ) : !read ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              Not read yet. The map can show what covers the block and suggest answers to some questions.
            </p>
            <Button size="sm" onClick={ground.start}>
              Read the map
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <TextButton onClick={() => open('ground')}>
              {bearing.length > SHOWN || others
                ? `See all ${bearing.length + others} found`
                : 'See what each one rests on'}
            </TextButton>
            {ground.problem && (
              <Button size="xs" variant="outline" onClick={ground.start}>
                Read again
              </Button>
            )}
          </div>
        )}
        {read && (
          <p className="text-2xs text-muted-foreground">
            Read {read.readOn}
            {read.asOf ? ` as the ground stood on ${read.asOf.date}` : ''} · {ha(read.footprintHa)} ha
          </p>
        )}
      </section>
      <ul className="divide-y divide-border border-y border-border" aria-label="Where each part stands">
        <Row
          title="Questions about the block"
          testId="summary-questions"
          detail={
            <>
              {standing(reading)}
              {next && (
                <span className="mt-0.5 block text-foreground">
                  Next: {splitQuestion(askedAs(next.pack.id, next.question.fact)).ask}
                </span>
              )}
            </>
          }
          badge={
            counts.raised > 0 && (
              <Badge tone="warning" size="sm">
                {counts.raised} raised
              </Badge>
            )
          }
          onOpen={() => open('block')}
        />
        <Row
          title="Prince George landscape order"
          testId="summary-landscape"
          detail={standing(landscape)}
          badge={
            landscape.list.counts.raised > 0 && (
              <Badge tone="warning" size="sm">
                {landscape.list.counts.raised} raised
              </Badge>
            )
          }
          onOpen={() => open('landscape')}
        />
        <Row title="Stream crossings" testId="summary-streams" detail={streams} onOpen={() => open('crossings')} />
        <Row title="Forest stewardship plan" testId="summary-fsp" detail={fsp} onOpen={() => open('fsp')} />
        <Row title="Records to get" testId="summary-records" detail={records} onOpen={() => open('records')} />
      </ul>
      <p className="px-3 py-2 text-2xs text-muted-foreground">
        The law is read as it stood on {plan.reviews[block.id]?.date ?? ground.reviewDate}. Change the date under
        Questions.
      </p>
    </div>
  )
}
