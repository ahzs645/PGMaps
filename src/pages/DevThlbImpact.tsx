import { useBlockImport } from '@/lib/forestry/useBlockImport'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { PlanBlockOffer, usePlanBlockRequested } from '@/components/forestry/PlanBlockOffer'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useMemo, useState } from 'react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { FormField, StyledSelect, NumberField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { formatNumber } from '@/lib/format'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { bboxOf } from './dev-avast/geometry'
import { albersBoxToLngLat } from './dev-avast/projection'
import { THLB_TOOL, type ThlbCommand } from './dev-thlb/interface/tool'
import { InputsPanel } from './dev-thlb/InputsPanel'
import { planAssessment } from './dev-thlb/inputs'
import { thlbPlanSummary } from './dev-thlb/exports'
import { ResultsPanel } from './dev-thlb/ResultsPanel'
import { ThlbMap } from './dev-thlb/ThlbMap'
import { inputSignature, useAnalysis } from './dev-thlb/useAnalysis'
import { useInputs } from './dev-thlb/useInputs'
import type { PolygonInput, Settings, Summary } from './dev-thlb/types'

/** The assessment outline's colour on the map. */
const AREA_COLOR = '#d946ef'

const twoDecimals = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const hectareColumn = (id: string, header: string, read: (row: Summary) => number | null) =>
  numberColumn<Summary>(id, header, read, { format: twoDecimals, width: 140 })

const AREA_COLUMNS = [
  textColumn<Summary>('id', 'Area', (row) => row.id, { width: 200 }),
  hectareColumn('areaHa', 'Area (ha)', (row) => row.areaHa),
  hectareColumn('thlbHa', 'Known THLB (ha)', (row) => row.thlbHa),
  hectareColumn('officialThlbHa', 'Official THLB (ha)', (row) => row.officialThlbHa),
  hectareColumn('proxyThlbHa', 'Proxy THLB (ha)', (row) => row.proxyThlbHa),
  hectareColumn('uncoveredHa', 'No source (ha)', (row) => row.uncoveredHa),
  hectareColumn('unknownFactorHa', 'Missing factor (ha)', (row) => row.unknownFactorHa),
  hectareColumn('matureThlbHa', 'Mature THLB (ha)', (row) => row.matureThlbHa),
  hectareColumn('deferralThlbHa', 'Deferral THLB (ha)', (row) => row.deferralThlbHa),
  hectareColumn('reductionHa', 'Reduction (ha)', (row) => row.reductionHa),
]

const MEASURES = [
  { value: 'affected', label: 'Affected THLB hectares only' },
  { value: 'scenario', label: 'Apply an assumed reduction rate' },
]

export default function DevThlbImpact() {
  useDocumentTitle('THLB impact · PGMaps')
  return <StepToolGate tool={THLB_TOOL}>{(opened) => <ThlbPage {...opened} />}</StepToolGate>
}

function ThlbPage(opened: Opened<typeof THLB_TOOL>) {
  const workspace = useStepWorkspace(THLB_TOOL, opened)
  const inputs = useInputs()
  useBlockImport((file) => void inputs.add('areas', [{ file, path: file.name }]))
  const analysis = useAnalysis()
  const fromPlan = usePlanBlockRequested()
  const [planArea, setPlanArea] = useState<PolygonInput | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings>({ matureAge: 80, reductionPercent: null, demo: false })
  const stale = !!analysis.result && analysis.signature !== inputSignature(inputs.entries, settings, planArea)
  const hasSource = inputs.entries.some((entry) => entry.role === 'official' || entry.role === 'proxy')
  const ready =
    inputs.pending === 0 &&
    inputs.entries.every((entry) => entry.status === 'ready') &&
    (!!planArea || inputs.entries.some((entry) => entry.role === 'areas')) &&
    hasSource
  const current = !!analysis.result && !stale
  const run = (next = settings) => {
    setSelected(null)
    workspace.setPhonePane('results')
    if (workspace.phone) workspace.closeStep()
    void analysis.run(inputs.entries, next, planArea)
  }
  const preview = settings.demo || current ? null : planArea
  const mapResult = fromPlan && stale ? null : analysis.result
  // The rows hold the numbers and the areas the shapes; the two share an id.
  const tableSources = useMemo(() => {
    const result = mapResult
    if (!result) return []
    const boxes = new Map(result.areas.map((area) => [area.id, albersBoxToLngLat(bboxOf(area.geometry))]))
    return [
      defineTableSource<Summary>({
        id: 'areas',
        label: 'Assessment areas',
        color: AREA_COLOR,
        shape: 'fill',
        rows: result.rows,
        columns: AREA_COLUMNS,
        getRowId: (row) => row.id,
        getRowCenter: (row) => {
          const box = boxes.get(row.id)
          return box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] : null
        },
        getRowBounds: (row) => boxes.get(row.id) ?? null,
      }),
    ]
  }, [mapResult])
  // The map's `Camera` already fits a selected area.
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selected,
    onSelectRow: (row: Summary) => setSelected(row.id),
    flyOnSelect: false,
    inlineButton: true,
  })
  const setDemo = (demo: boolean) => setSettings((previous) => ({ ...previous, demo }))
  const tryExample = () => {
    setDemo(true)
    run({ ...settings, demo: true })
  }
  const ownFiles = () => {
    setDemo(false)
    workspace.showStep('inputs')
  }
  const measure = {
    options: MEASURES,
    disabled: analysis.busy,
    value: settings.reductionPercent === null ? 'affected' : 'scenario',
    onValueChange: (value: string) =>
      setSettings((previous) => ({ ...previous, reductionPercent: value === 'affected' ? null : 100 })),
  }
  const canRun = !analysis.busy && inputs.pending === 0 && (settings.demo || ready)
  const missing = planArea
    ? 'Add at least one official or proxy THLB dataset.'
    : 'Add assessment areas and at least one official or proxy THLB dataset.'
  function runCommand(id: ThlbCommand) {
    if (id === 'run') run()
    else if (id === 'cancelRun') analysis.cancel()
    else if (settings.demo) ownFiles()
    else tryExample()
  }
  return (
    <StepWorkspace
      state={workspace}
      back={<ForestryBackLink />}
      place={planArea?.id ?? (settings.demo ? 'Synthetic example' : undefined)}
      status={current ? 'Results up to date' : stale ? 'Run again to update the results' : 'Not run yet'}
      widgets={{ measure: <StyledSelect aria-label="Impact measure" className="h-7 w-56 text-xs" {...measure} /> }}
      states={{
        run: {
          disabled: !canRun,
          reason: analysis.busy ? 'An analysis is running.' : missing,
          label: analysis.result && !analysis.busy ? 'Run again' : undefined,
        },
        cancelRun: { disabled: !analysis.busy, reason: 'Nothing is running.' },
        example: {
          disabled: analysis.busy || inputs.pending > 0,
          pressed: settings.demo,
          label: settings.demo ? 'Use my files' : undefined,
        },
      }}
      presentations={{ run: { captionFrom: 'lg', emphasis: 'primary' } }}
      onCommand={runCommand}
      stepStatus={{ inputs: ready ? 'done' : 'todo', settings: current ? 'done' : 'todo' }}
      steps={{
        inputs: (
          <>
            {planArea && (
              <div className="space-y-1 border-b px-3 py-2 text-xs" data-thlb-entry="plan">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 [overflow-wrap:anywhere]">Assessment area · {planArea.id}</span>
                  <Button size="xs" variant="outline" disabled={analysis.busy} onClick={() => setPlanArea(null)}>
                    Remove
                  </Button>
                </div>
                {!hasSource && <p>Next, add official or proxy THLB data under Inputs.</p>}
                {ready && !current && !analysis.busy && <p>Review assumptions, then run the analysis.</p>}
              </div>
            )}
            {!fromPlan && (
              <div className="border-b bg-background px-3 py-3">
                <p className="mb-3 text-xs leading-5 text-muted-foreground">
                  Intersect assessment polygons with official and proxy THLB. Review source coverage, weighted hectares
                  and optional forest-age and deferral breakdowns.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={analysis.busy || inputs.pending > 0}
                    data-thlb-demo
                    onClick={tryExample}
                  >
                    Run synthetic example
                  </Button>
                  {settings.demo && (
                    <Button size="sm" variant="outline" disabled={analysis.busy} onClick={ownFiles}>
                      Use my files
                    </Button>
                  )}
                </div>
                {settings.demo && (
                  <InlineAlert tone="warning" className="mt-3">
                    Synthetic example mode. Imported files are ignored until you choose “Use my files”.
                  </InlineAlert>
                )}
              </div>
            )}
            <InputsPanel inputs={inputs} disabled={analysis.busy} hasPlanArea={!!planArea} />
          </>
        ),
        settings: (
          <>
            <SidebarSection title="Analysis assumptions">
              <fieldset disabled={analysis.busy} className="space-y-4">
                <NumberField
                  label="Mature age threshold (assumption)"
                  value={settings.matureAge}
                  onValueChange={(value) => setSettings((current) => ({ ...current, matureAge: value }))}
                  min={0}
                  step={1}
                  updateOn="change"
                  clampOn="commit"
                  unit="years"
                  description="Defaults to 80 years. Confirm the appropriate threshold for your TSA and purpose. Uses the imported age as recorded."
                />
                <FormField label="Impact measure">
                  <StyledSelect {...measure} />
                </FormField>
                {settings.reductionPercent !== null && (
                  <NumberField
                    label="Assumed THLB reduction"
                    value={settings.reductionPercent}
                    onValueChange={(value) => setSettings((current) => ({ ...current, reductionPercent: value }))}
                    min={0}
                    max={100}
                    step={1}
                    updateOn="change"
                    clampOn="commit"
                    unit="%"
                    description="100% represents a non-harvest scenario. A lower rate is a uniform conditional-harvest assumption, not a measured timber-supply effect."
                  />
                )}
              </fieldset>
            </SidebarSection>
            <SidebarSection title="How hectares are counted">
              <p className="text-xs leading-5 text-muted-foreground">
                Each intersected piece contributes its BC Albers area × THLB factor. Official data takes precedence,
                including zero and missing factors. Proxy data fills uncovered ground. No source means unknown. The
                combined total uses the union of assessment areas.
              </p>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                Proxy THLB supports strategic planning. It does not replace an operational assessment or the THLB used
                in a specific AAC determination. Old-growth deferral overlap does not itself establish a harvest
                prohibition.
              </p>
            </SidebarSection>
          </>
        ),
      }}
      views={{
        map: (
          <TilePane title="Assessment map" actions={table.button}>
            {() => (
              <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
                <ThlbMap
                  result={mapResult}
                  preview={preview}
                  selected={selected}
                  onSelect={setSelected}
                  table={table}
                />
              </div>
            )}
          </TilePane>
        ),
        results: (
          <TilePane title="Results">
            {() => (
              <div className="min-h-0 flex-1 overflow-auto">
                <SidebarSection title="Run analysis">
                  <div className="flex gap-2">
                    <Button
                      disabled={analysis.busy || inputs.pending > 0 || (!settings.demo && !ready)}
                      onClick={() => run()}
                      data-thlb-run
                    >
                      {analysis.busy ? 'Running…' : analysis.result ? 'Run again' : 'Run analysis'}
                    </Button>
                    {analysis.busy && (
                      <Button variant="outline" onClick={analysis.cancel}>
                        Cancel
                      </Button>
                    )}
                  </div>
                  {!ready && !settings.demo && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {planArea
                        ? 'Add at least one official or proxy THLB dataset.'
                        : 'Add assessment areas and at least one official or proxy THLB dataset.'}
                    </p>
                  )}
                  {analysis.message && (
                    <p role="status" className="mt-3 text-xs text-muted-foreground">
                      {analysis.message}
                    </p>
                  )}
                  {analysis.error && (
                    <InlineAlert tone="error" className="mt-3">
                      {analysis.error}
                    </InlineAlert>
                  )}
                  {stale && (
                    <InlineAlert tone="warning" className="mt-3">
                      Inputs or assumptions changed. Run again before exporting.
                    </InlineAlert>
                  )}
                </SidebarSection>
                {analysis.result && (
                  <ResultsPanel
                    result={analysis.result}
                    stale={stale || analysis.busy || inputs.pending > 0}
                    selected={selected}
                    onSelect={setSelected}
                  />
                )}
              </div>
            )}
          </TilePane>
        ),
      }}
      table={table}
      offer={
        <PlanBlockOffer
          action="Add assessment area"
          automatic
          detail="Add an official or proxy THLB file to measure the block."
          onUse={(block) => {
            if (analysis.busy) throw Error('Finish or cancel the current analysis first.')
            setPlanArea(planAssessment(block.name, block.geometry))
            setSettings((previous) => ({ ...previous, demo: false }))
            setSelected(null)
            workspace.showStep('inputs')
          }}
          applied={(block) => planArea?.key === shapeSignature(block.geometry)}
          result={() =>
            current && analysis.result && !analysis.busy && !inputs.pending && planArea
              ? thlbPlanSummary(analysis.result, planArea.key)
              : null
          }
        />
      }
    />
  )
}
