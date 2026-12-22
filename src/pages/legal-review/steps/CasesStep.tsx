import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { Measure } from '@/lib/chartMarks'
import { categories } from '@/lib/plotExport'
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { ToolSection } from '@/components/ui/tool-section'
import { REVIEW_SCOPES, type ReviewScopeId } from '@/lib/legal/review/scopes'
import type { LegalScenario } from '@/lib/legal/scenarios/scenarios'
import { cn } from '@/lib/utils'
import { CASE_COLOURS, CASE_STANDING_WORDS } from '../colors'
import { caseScenario, caseScopeLabel, type CaseSummary, type ReviewFile } from '../reviewFile'
import { caseStanding, recordStatus } from '../standing'
import type { ShapeCommands } from './CaseGround'
import { ScenarioSection } from './ScenarioSection'

export interface CasesStepProps {
  file: ReviewFile
  summaries: CaseSummary[]
  selected: string | null
  onSelect: (id: string) => void
  /** The scope new cases and imported shapes take. */
  scope: ReviewScopeId
  onScope: (scope: ReviewScopeId) => void
  onAdd: (scope: ReviewScopeId) => void
  /** Draw block and Import GeoJSON, the tool's own commands. */
  shapeCommands: ShapeCommands
  onRename: (id: string, name: string) => void
  onNote: (id: string, note: string) => void
  onRemove: (id: string) => void
  /** Opens the review of the selected case. */
  onReview: () => void
  onTitle: (title: string) => void
  /** Why a scope cannot take cases yet (no releases in the profile), by scope. */
  unavailable: Partial<Record<ReviewScopeId, string>>
  /** The example scenarios: add one as a case, or open them all as a new review. */
  scenariosOpen: boolean
  onScenariosOpen: (open: boolean) => void
  onAddScenario: (s: LegalScenario, date?: string) => void
  onAddPit: () => void
  onLoadAllScenarios: () => void
  scenariosRef?: (el: HTMLDivElement | null) => void
}

/** A case's rules by where they stand, in the order and colours of its bar; `not assessed` has no standing colour. */
const SHARES = [
  { key: 'raised', word: 'raised', colour: CASE_COLOURS.raised },
  { key: 'open', word: 'waiting', colour: CASE_COLOURS.open },
  { key: 'settled', word: 'settled', colour: CASE_COLOURS.settled },
  { key: 'notAssessed', word: 'not assessed', colour: 'hsl(var(--muted-foreground) / 0.45)' },
] as const

/**
 * Where a case's rules stand, under its name: one bar and the counts that are not zero, each led by its colour, so the
 * counts are the bar's legend. It is what the *Findings by case* table printed beside the map, here in the list a case
 * is chosen from. A gravel pit's footprint has records to get in place of rules.
 */
function CaseCounts({ s }: { s: CaseSummary }) {
  if (s.recordsNeeded !== undefined)
    return <span className="block text-muted-foreground">{recordStatus(s.recordsNeeded)}</span>
  if (s.error) return <span className="block text-muted-foreground">Could not be evaluated: {s.error}</span>
  const total = SHARES.reduce((n, share) => n + s[share.key], 0)
  if (!total) return null
  return (
    <span className="block space-y-1" data-testid="legal-review-case-counts">
      <span className="flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {SHARES.map(
          (share) =>
            s[share.key] > 0 && (
              <Measure
                key={share.key}
                min={0}
                max={total}
                value={s[share.key]}
                color={share.colour}
                className="block h-full"
              />
            ),
        )}
      </span>
      <span className="flex flex-wrap gap-x-2.5 text-muted-foreground">
        {SHARES.map(
          (share) =>
            s[share.key] > 0 && (
              <span key={share.key} className="inline-flex items-center gap-1 tabular-nums">
                <i aria-hidden="true" className="size-1.5 rounded-full" style={{ background: share.colour }} />
                {s[share.key]} {share.word}
              </span>
            ),
        )}
      </span>
    </span>
  )
}

/** Step 1: what is reviewed. Each case is one thing reviewed in one scope, with its own answers. */
export function CasesStep({
  file,
  summaries,
  selected,
  onSelect,
  scope,
  onScope,
  onAdd,
  shapeCommands,
  onRename,
  onNote,
  onRemove,
  onReview,
  onTitle,
  unavailable,
  scenariosOpen,
  onScenariosOpen,
  onAddScenario,
  onAddPit,
  onLoadAllScenarios,
  scenariosRef,
}: CasesStepProps) {
  const [query, setQuery] = useState('')
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const current = file.cases.find((c) => c.id === selected)
  const needle = query.trim().toLowerCase()
  const visibleCases = needle
    ? file.cases.filter(
        (c) =>
          c.name.toLowerCase().includes(needle) ||
          caseScopeLabel(c).toLowerCase().includes(needle) ||
          (c.note ?? '').toLowerCase().includes(needle),
      )
    : file.cases
  const ruleCases = visibleCases.flatMap((c) => {
    const s = byId.get(c.id)
    return s && !s.error && s.recordsNeeded === undefined && SHARES.some((share) => s[share.key] > 0)
      ? [{ name: c.name, summary: s }]
      : []
  })
  return (
    <>
      <ToolSection title={`Cases (${file.cases.length})`} defaultOpen>
        {file.cases.length ? (
          <div className="space-y-1.5">
            {file.cases.length > 5 && (
              <SearchInput
                icon
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onClear={() => setQuery('')}
                placeholder="Filter cases by name or scope"
                aria-label="Filter cases"
                data-map-search-input="false"
                data-testid="legal-review-case-filter"
              />
            )}
            {ruleCases.length > 0 && (
              <AnalysisFigureButton
                label="Rule counts by case"
                build={() =>
                  categories(
                    'Rule counts for filtered cases with findings',
                    'Rules',
                    ruleCases.map((c) => c.name),
                    SHARES.map((share) => ({
                      name: share.word,
                      color: share.colour,
                      values: ruleCases.map((c) => c.summary[share.key]),
                    })),
                  )
                }
              />
            )}
            <ul className="space-y-1" data-testid="legal-review-cases">
              {visibleCases.map((c) => {
                const s = byId.get(c.id)
                const standing = s ? caseStanding(s) : 'notAssessed'
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(c.id)}
                      aria-pressed={c.id === selected}
                      className={cn(
                        'block w-full space-y-1 rounded border border-border px-2 py-1.5 text-left text-xs',
                        c.id === selected ? 'border-primary bg-muted' : 'hover:bg-muted/50',
                      )}
                      data-case={c.id}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: CASE_COLOURS[standing] }}
                        />
                        <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                        <span className="shrink-0 text-muted-foreground">
                          {c.scenario ? 'Example · ' : ''}
                          {caseScopeLabel(c)} · <span className="tabular-nums">{c.review.date}</span>
                        </span>
                        <span className="sr-only">{CASE_STANDING_WORDS[standing]}</span>
                      </span>
                      {s && <CaseCounts s={s} />}
                    </button>
                  </li>
                )
              })}
            </ul>
            {needle && !visibleCases.length && (
              <p className="text-xs text-muted-foreground">No case matches “{query.trim()}”.</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No cases yet. Add one below, draw a block on the map, import a GeoJSON file of shapes, or add an example
            scenario.
          </p>
        )}
      </ToolSection>
      {current && (
        <ToolSection title={`Selected · ${current.name}`} defaultOpen>
          <div className="space-y-2">
            {caseScenario(current) && (
              <p className="text-xs text-muted-foreground">
                From the example scenario “{caseScenario(current)!.title}”, on {current.review.date}. Its answers are
                the scenario’s; Evidence shows what to look for and its other dates.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" onClick={onReview}>
                Evidence for this case
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => onRemove(current.id)}>
                <Trash2 className="size-3.5" />
                Remove case
              </Button>
            </div>
            <FormField label="Name">
              <input
                className={FORM_INPUT_CLASS}
                value={current.name}
                onChange={(e) => onRename(current.id, e.target.value)}
              />
            </FormField>
            <FormField label="Note">
              <textarea
                className={cn(FORM_INPUT_CLASS, 'min-h-16')}
                value={current.note ?? ''}
                onChange={(e) => onNote(current.id, e.target.value)}
              />
            </FormField>
          </div>
        </ToolSection>
      )}
      <ToolSection
        title="Add cases"
        defaultOpen
        help="A case's scope chooses the releases it starts with (the forestry profile). It decides nothing about whether a law applies: each release asks that first."
      >
        <div className="space-y-2">
          <SelectField label="Scope" value={scope} onValueChange={(v) => onScope(v as ReviewScopeId)}>
            {(Object.keys(REVIEW_SCOPES) as ReviewScopeId[]).map((id) => (
              <option key={id} value={id} disabled={!!unavailable[id]}>
                {REVIEW_SCOPES[id].label}
                {unavailable[id] ? ' (no releases yet)' : ''}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-1.5">
            <Button type="button" size="sm" onClick={() => onAdd(scope)} disabled={!!unavailable[scope]}>
              Add {REVIEW_SCOPES[scope].label.toLowerCase()}
            </Button>
            {shapeCommands('importShapes', { caption: 'Import GeoJSON…' })}
            <div className="col-span-2 grid">{shapeCommands('drawBlock')}</div>
          </div>
          <Button size="sm" variant="outline" onClick={onAddPit}>
            Add gravel pit and access road example
          </Button>
          {unavailable[scope] && <p className="text-xs text-muted-foreground">{unavailable[scope]}</p>}
        </div>
      </ToolSection>
      <ScenarioSection
        open={scenariosOpen}
        onOpenChange={onScenariosOpen}
        onAdd={onAddScenario}
        onLoadAll={onLoadAllScenarios}
        sectionRef={scenariosRef}
      />
      <ToolSection title="Review" defaultOpen help="The review's title prints on its record and summary.">
        <FormField label="Title">
          <input
            className={FORM_INPUT_CLASS}
            value={file.title ?? ''}
            placeholder="Legal review"
            onChange={(e) => onTitle(e.target.value)}
          />
        </FormField>
      </ToolSection>
    </>
  )
}
