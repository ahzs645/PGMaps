import { Link } from 'react-router-dom'
import { FlaskConical } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { ToolSection } from '@/components/ui/tool-section'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import {
  EXPECT_WORDS,
  SCENARIO_KINDS,
  SCENARIOS,
  scenarioDates,
  type FindingStatus,
  type LegalScenario,
  type ScenarioKind,
} from '@/lib/legal/scenarios/scenarios'
import { cn } from '@/lib/utils'

const TONE: Record<FindingStatus, BadgeTone> = {
  review_required: 'warning',
  missing_evidence: 'info',
  condition_not_triggered: 'success',
  outside_scope: 'success',
  outside_source_window: 'neutral',
}

/** The legal rules workbench's address that opens a scenario there. */
export const workbenchLink = (id: string) => `/dev/legal-rules?scenario=${encodeURIComponent(id)}`

/**
 * The example scenarios, shared with the legal rules workbench: each adds a case with the
 * scenario's scope, date and answers. Nothing here is a real block's record.
 */
export function ScenarioSection({
  open,
  onOpenChange,
  onAdd,
  onLoadAll,
  sectionRef,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (s: LegalScenario, date?: string) => void
  onLoadAll: () => void
  sectionRef?: (el: HTMLDivElement | null) => void
}) {
  const kinds = Object.keys(SCENARIO_KINDS) as ScenarioKind[]
  return (
    <div ref={sectionRef}>
      <ToolSection
        title="Example scenarios"
        summary={`${SCENARIOS.length} examples`}
        open={open}
        onOpenChange={onOpenChange}
        data-testid="legal-review-scenarios"
        help="Public cases from the dated back-test, a date check and invented worked examples. Each adds a case with its scope, date and answers; the legal rules workbench loads the same list. A scenario’s answers are its own and decide nothing."
      >
        <div className="space-y-3">
          {kinds.map((kind) => (
            <div key={kind} className="space-y-1">
              <p className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                {SCENARIO_KINDS[kind].label}
              </p>
              <ul className="space-y-1">
                {SCENARIOS.filter((s) => s.kind === kind).map((s) => (
                  <li
                    key={s.id}
                    className="flex items-start gap-2 rounded border border-border px-2 py-1.5 text-xs"
                    data-scenario={s.id}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{s.title}</p>
                      <p className="text-muted-foreground">
                        {REVIEW_SCOPES[s.scope].label} · {s.date}
                        {s.dates && s.dates.length > 1 ? ` · ${s.dates.length} dates` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onAdd(s)}
                      aria-label={`Add the scenario ${s.title}`}
                    >
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={onLoadAll}>
              <FlaskConical className="size-3.5" />
              Open every scenario as a new review
            </Button>
            <Button type="button" size="sm" variant="ghost" asChild>
              <Link to="/dev/legal-rules?tab=scenarios">Scenarios in the workbench ↗</Link>
            </Button>
          </div>
        </div>
      </ToolSection>
    </div>
  )
}

/** The scenario a selected case came from: where its answers come from, its dates and what to look for. */
export function CaseScenarioPanel({
  scenario,
  date,
  onReplay,
}: {
  scenario: LegalScenario
  date: string
  onReplay: (date: string) => void
}) {
  const dates = scenarioDates(scenario)
  const looks = scenario.expect.filter((e) => e.date === date)
  return (
    <div className="space-y-2 rounded border border-primary/40 bg-muted/40 p-2 text-xs" data-testid="case-scenario">
      <p className="flex flex-wrap items-center gap-1">
        <Badge tone="info" size="sm">
          Example scenario
        </Badge>
        <span className="text-muted-foreground">{SCENARIO_KINDS[scenario.kind].label}</span>
      </p>
      {dates.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Review the case on">
          {dates.map((d) => (
            <button
              key={d.date}
              type="button"
              aria-pressed={d.date === date}
              onClick={() => onReplay(d.date)}
              className={cn(
                'rounded border border-border px-1.5 py-0.5',
                d.date === date ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
            >
              {d.label} · {d.date}
            </button>
          ))}
        </div>
      )}
      {looks.length > 0 && (
        <ul className="space-y-1" aria-label="What to look for">
          {looks.map((e) => (
            <li key={`${e.instrument}:${e.rule}`} className="flex items-start gap-1.5">
              <Badge tone={TONE[e.status]} size="sm" className="shrink-0">
                {EXPECT_WORDS[e.status]}
              </Badge>
              <span>{e.note}</span>
            </li>
          ))}
        </ul>
      )}
      <DisclosureRow title="About this scenario" summary={scenario.summary}>
        <p>{scenario.summary}</p>
        <p className="text-muted-foreground">
          {scenario.provenance}
          {scenario.link && (
            <>
              {' '}
              <a className="underline" href={scenario.link.url} target="_blank" rel="noopener noreferrer">
                {scenario.link.label}
              </a>
            </>
          )}
        </p>
        <Link className="underline" to={workbenchLink(scenario.id)}>
          Open it in the legal rules workbench
        </Link>
      </DisclosureRow>
    </div>
  )
}
