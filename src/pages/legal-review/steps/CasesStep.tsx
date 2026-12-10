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
            <ul className="space-y-1" data-testid="legal-review-cases">
              {visibleCases.map((c) => {
                const s = byId.get(c.id)
                const standing = s ? caseStanding(s) : 'notAssessed'
                const countsHint = !s
                  ? ''
                  : s.recordsNeeded !== undefined
                    ? recordStatus(s.recordsNeeded)
                    : s.error
                      ? 'could not be evaluated'
                      : s.raised
                        ? `${s.raised} raised`
                        : s.open
                          ? `${s.open} ${s.open === 1 ? 'rule' : 'rules'} open`
                          : s.notAssessed
                            ? `${s.notAssessed} not assessed`
                            : 'settled'
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(c.id)}
                      aria-pressed={c.id === selected}
                      className={cn(
                        'flex w-full items-center gap-2 rounded border border-border px-2 py-1 text-left text-xs',
                        c.id === selected ? 'border-primary bg-muted' : 'hover:bg-muted/50',
                      )}
                      data-case={c.id}
                    >
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: CASE_COLOURS[standing] }}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {c.scenario ? 'Example · ' : ''}
                        {caseScopeLabel(c)}
                        {countsHint ? ` · ${countsHint}` : ''}
                        {c.shape ? '' : ' · no shape'}
                      </span>
                      <span className="sr-only">{CASE_STANDING_WORDS[standing]}</span>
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
                the scenario’s; Review shows what to look for and its other dates.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" onClick={onReview}>
                Review this case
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
