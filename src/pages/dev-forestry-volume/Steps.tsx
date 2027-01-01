/**
 * The timber volume page's three steps, each a workflow editor: the area, the sources (what can give a
 * volume here, and the files brought), and the inventory's settings. Values and choices here; the
 * estimates themselves are the Estimates pane's.
 */
import { MapPinned, PenLine, Trash2, X } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { FileDropField } from '@/components/ui/file-drop-field'
import { CheckboxField, FormField, NumberField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { TableFrame } from '@/components/ui/table-frame'
import { area as albersArea, SQ_M_PER_HA, toAlbers } from '@/lib/geo/albersOverlay'
import { GEO_FILE_ACCEPT } from '@/lib/geoFileImport'
import { STATUS_LABELS, type MethodStatus } from '@/lib/forestry/timberVolume/methods'
import { TAPER_BEC_ZONES } from '@/lib/forestry/timberVolume/taper/treeVolume'
import { QUANTITY_LABELS, type VolumeQuantity } from '@/lib/forestry/timberVolume/types'
import {
  VRI_AVAST_RULES,
  VRI_BASELINE_RULES,
  VRI_PG_SCENARIO,
  type VriDeadRule,
  type VriUtilizationRule,
  type VriVolumeRules,
} from '@/lib/forestry/vriVolume'
import { IMPORT_KINDS, type ImportKind, type TimberVolumeState } from './useTimberVolume'

const ha = (shape: Parameters<typeof toAlbers>[0]) => {
  try {
    return albersArea(toAlbers(shape)) / SQ_M_PER_HA
  } catch {
    return null
  }
}

export const STATUS_TONES: Record<MethodStatus, BadgeTone> = {
  ready: 'success',
  partial: 'info',
  available: 'info',
  'no-values': 'neutral',
  'needs-file': 'warning',
  'needs-calibration': 'neutral',
  outside: 'neutral',
  unavailable: 'danger',
}

export const UTILIZATION_OPTIONS: { value: string; label: string }[] = [
  { value: '125', label: '12.5 cm DBH' },
  { value: '175', label: '17.5 cm DBH' },
  { value: '225', label: '22.5 cm DBH' },
  { value: 'species', label: 'By species (pine 12.5, others 17.5)' },
]

export function AreaStep({
  state,
  drawing,
  onDraw,
  onUseView,
  onExample,
}: {
  state: TimberVolumeState
  drawing: boolean
  onDraw: () => void
  onUseView: () => void
  onExample: () => void
}) {
  return (
    <div className="space-y-3 p-2 text-xs" data-testid="timber-volume-area-step">
      <FileDropField
        label="Blocks and volume files"
        filesLabel="Add files"
        folderLabel="Add folder"
        dropHint="Drop blocks, a volume GeoTIFF or a volume layer here"
        accept={`${GEO_FILE_ACCEPT},.tif,.tiff`}
        onFiles={(picked) => void state.importFiles(picked.map((p) => p.file))}
        onError={(e) =>
          state.setNotice({ text: e instanceof Error ? e.message : 'The files could not be read.', error: true })
        }
        dropProps={{ 'data-testid': 'timber-volume-drop' }}
      />
      <p className="text-2xs text-muted-foreground">
        Polygons become areas (a shapefile folder from ArcGIS Pro, KML, GeoJSON). A GeoTIFF of m³/ha, or a polygon layer
        with a volume field, becomes a source in step 2.
      </p>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant={drawing ? 'default' : 'outline'} onClick={onDraw}>
          <PenLine className="size-3.5" aria-hidden="true" />
          {drawing ? 'Finish area' : 'Draw area'}
        </Button>
        <Button size="sm" variant="outline" onClick={onUseView}>
          <MapPinned className="size-3.5" aria-hidden="true" />
          Use the map view
        </Button>
        <Button size="sm" variant="ghost" onClick={onExample}>
          093G086 example
        </Button>
      </div>
      {drawing && (
        <InlineAlert>Click corners on the map; click the first corner or double-click to finish.</InlineAlert>
      )}
      {state.areas.length > 0 && (
        <ul className="divide-y rounded-md border" aria-label="Areas">
          {state.areas.length > 1 && (
            <li>
              <button
                type="button"
                aria-pressed={state.selected === 'all'}
                className="w-full px-2 py-1.5 text-left hover:bg-accent aria-pressed:bg-accent aria-pressed:font-medium"
                onClick={() => state.setSelected('all')}
              >
                All {state.areas.length} areas as one
              </button>
            </li>
          )}
          {state.areas.map((a) => {
            const size = ha(a.shape)
            return (
              <li key={a.id} className="flex items-center gap-1 pr-1">
                <button
                  type="button"
                  aria-pressed={state.selected === a.id}
                  className="flex min-w-0 flex-1 items-baseline justify-between gap-2 px-2 py-1.5 text-left hover:bg-accent aria-pressed:bg-accent aria-pressed:font-medium"
                  onClick={() => state.setSelected(a.id)}
                >
                  <span className="truncate">{a.name}</span>
                  {size !== null && (
                    <span className="shrink-0 tabular-nums text-muted-foreground">{size.toFixed(2)} ha</span>
                  )}
                </button>
                <Button
                  size="icon-2xs"
                  variant="ghost"
                  aria-label={`Remove ${a.name}`}
                  onClick={() => state.removeArea(a.id)}
                >
                  <X className="size-3" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const quantityOptions = (Object.keys(QUANTITY_LABELS) as VolumeQuantity[])
  .filter((q) => q !== 'biomass-scenario')
  .map((q) => ({ value: q, label: QUANTITY_LABELS[q] }))
const kindOptions = (Object.keys(IMPORT_KINDS) as ImportKind[]).map((k) => ({ value: k, label: IMPORT_KINDS[k].label }))

export function SourcesStep({ state }: { state: TimberVolumeState }) {
  const groups: { title: string; statuses: MethodStatus[] }[] = [
    { title: 'Estimated for this area', statuses: ['ready', 'partial', 'available', 'no-values', 'unavailable'] },
    { title: 'Bring a file', statuses: ['needs-file'] },
    { title: 'Run outside this page', statuses: ['outside'] },
    { title: 'Need a calibrated model first', statuses: ['needs-calibration'] },
  ]
  return (
    <div className="space-y-3 p-2 text-xs" data-testid="timber-volume-sources-step">
      {state.rasters.length + state.layers.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="font-semibold">Files you brought</h3>
          {state.rasters.map((r) => {
            const read = state.rasterReads[r.id]
            return (
              <div key={r.id} className="space-y-1 rounded-md border p-1.5">
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate font-medium" title={r.name}>
                    {r.name}
                  </span>
                  {read?.loading && <span className="text-muted-foreground">reading…</span>}
                  <Button
                    size="icon-2xs"
                    variant="ghost"
                    aria-label={`Remove ${r.name}`}
                    onClick={() => state.setRasters((list) => list.filter((x) => x.id !== r.id))}
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </div>
                <StyledSelect
                  value={r.kind}
                  aria-label={`What ${r.name} is`}
                  onValueChange={(v) =>
                    state.setRasters((list) =>
                      list.map((x) =>
                        x.id === r.id
                          ? { ...x, kind: v as ImportKind, quantity: IMPORT_KINDS[v as ImportKind].quantity }
                          : x,
                      ),
                    )
                  }
                  options={kindOptions}
                />
                <StyledSelect
                  value={r.quantity}
                  aria-label={`The volume ${r.name} holds`}
                  onValueChange={(v) =>
                    state.setRasters((list) =>
                      list.map((x) => (x.id === r.id ? { ...x, quantity: v as VolumeQuantity } : x)),
                    )
                  }
                  options={quantityOptions}
                />
                {read?.error && <InlineAlert tone="error">{read.error}</InlineAlert>}
              </div>
            )
          })}
          {state.layers.map((l) => (
            <div key={l.id} className="space-y-1 rounded-md border p-1.5">
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                <Button
                  size="icon-2xs"
                  variant="ghost"
                  aria-label={`Remove ${l.name}`}
                  onClick={() => state.setLayers((list) => list.filter((x) => x.id !== l.id))}
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
              <StyledSelect
                value={l.field}
                aria-label={`Volume field of ${l.name}`}
                onValueChange={(v) =>
                  state.setLayers((list) => list.map((x) => (x.id === l.id ? { ...x, field: v } : x)))
                }
                options={l.fields.map((f) => ({ value: f, label: `${f} (m³/ha)` }))}
              />
              <StyledSelect
                value={l.kind}
                aria-label={`What ${l.name} is`}
                onValueChange={(v) =>
                  state.setLayers((list) => list.map((x) => (x.id === l.id ? { ...x, kind: v as ImportKind } : x)))
                }
                options={kindOptions}
              />
              <StyledSelect
                value={l.quantity}
                aria-label={`The volume ${l.name} holds`}
                onValueChange={(v) =>
                  state.setLayers((list) =>
                    list.map((x) => (x.id === l.id ? { ...x, quantity: v as VolumeQuantity } : x)),
                  )
                }
                options={quantityOptions}
              />
            </div>
          ))}
        </section>
      )}
      <FieldSection state={state} />
      <section className="space-y-1.5 rounded-md border p-1.5" data-testid="timber-volume-biomass">
        <div className="flex items-center gap-1">
          <CheckboxField
            label="ESA CCI biomass as stem volume (scenario)"
            checked={state.biomass.enabled}
            onCheckedChange={(enabled) => state.setBiomass((b) => ({ ...b, enabled }))}
          />
          <InfoTip label="About the biomass scenario" bubbleClassName="max-w-72">
            Above-ground biomass (Mg/ha, 100 m, ESA Climate Change Initiative v7) times the share in stems, divided by
            the wood&apos;s basic density, gives an m³/ha. Branches, bark, species, utilization and defect are not
            resolved: it is a sensitivity check where no volume source covers the ground, never a merchantable volume.
          </InfoTip>
        </div>
        {state.biomass.enabled && (
          <div className="grid grid-cols-3 gap-1">
            <FormField label="Year">
              <StyledSelect
                value={String(state.biomass.year)}
                onValueChange={(v) => state.setBiomass((b) => ({ ...b, year: Number(v) }))}
                options={Array.from({ length: 10 }, (_, i) => 2024 - i).map((y) => ({
                  value: String(y),
                  label: String(y),
                }))}
              />
            </FormField>
            <NumberField
              label="Stem share"
              value={state.biomass.stemFraction}
              min={0.3}
              max={1}
              step={0.05}
              onValueChange={(stemFraction) => state.setBiomass((b) => ({ ...b, stemFraction }))}
            />
            <NumberField
              label="Wood Mg/m³"
              value={state.biomass.woodDensityMgM3}
              min={0.25}
              max={0.8}
              step={0.01}
              onValueChange={(woodDensityMgM3) => state.setBiomass((b) => ({ ...b, woodDensityMgM3 }))}
            />
          </div>
        )}
      </section>
      {groups.map((g) => {
        const rows = state.states.filter((s) => g.statuses.includes(s.status))
        if (!rows.length) return null
        return (
          <section key={g.title} className="space-y-1">
            <h3 className="font-semibold">{g.title}</h3>
            <ul className="space-y-1.5">
              {rows.map(({ method, status }) => (
                <li key={method.id} className="space-y-0.5">
                  <div className="flex items-center gap-1">
                    <a
                      className="min-w-0 flex-1 truncate hover:underline"
                      href={method.page}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {method.name}
                    </a>
                    <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
                  </div>
                  <p className="text-2xs text-muted-foreground">{method.needs}</p>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

/** Named rule sets: the inventory as published, how AVAST derives CMM_m3ha, and the Prince George TSR scenario. */
const RULE_PRESETS: { value: string; label: string; rules: VriVolumeRules }[] = [
  { value: 'baseline', label: 'Inventory as published (17.5 cm, live, all ages)', rules: VRI_BASELINE_RULES },
  { value: 'avast', label: 'AVAST (17.5 cm, live + dead, 60+ years)', rules: VRI_AVAST_RULES },
  { value: 'pg-tsr', label: 'Prince George TSR (pine 12.5 cm, dead shelf life, 60+)', rules: VRI_PG_SCENARIO },
]
const presetOf = (r: VriVolumeRules) =>
  RULE_PRESETS.find(
    (p) => p.rules.utilization === r.utilization && p.rules.dead === r.dead && p.rules.minAge === r.minAge,
  )?.value ?? 'custom'

export function SettingsStep({ state }: { state: TimberVolumeState }) {
  const { rules, setRules } = state
  const preset = presetOf(rules)
  return (
    <div className="space-y-3 p-2 text-xs" data-testid="timber-volume-settings-step">
      <FormField label="The best figure measures">
        <StyledSelect
          value={state.target}
          onValueChange={(v) => state.setTarget(v as VolumeQuantity)}
          options={(['net-inventory', 'gross-merchantable', 'gross-stem'] as const).map((value) => ({
            value,
            label: QUANTITY_LABELS[value],
          }))}
        />
      </FormField>
      <FormField label="Rules">
        <StyledSelect
          value={preset}
          onValueChange={(v) => {
            const next = RULE_PRESETS.find((p) => p.value === v)
            if (next) setRules((r) => ({ ...next.rules, asOfYear: r.asOfYear }))
          }}
          options={[
            ...RULE_PRESETS.map(({ value, label }) => ({ value, label })),
            ...(preset === 'custom' ? [{ value: 'custom', label: 'Your own settings' }] : []),
          ]}
        />
      </FormField>
      <FormField label="Utilization (minimum DBH)">
        <StyledSelect
          value={String(rules.utilization)}
          onValueChange={(v) =>
            setRules((r) => ({ ...r, utilization: (v === 'species' ? 'species' : Number(v)) as VriUtilizationRule }))
          }
          options={UTILIZATION_OPTIONS}
        />
      </FormField>
      <FormField label="Dead volume">
        <StyledSelect
          value={rules.dead}
          onValueChange={(v) => setRules((r) => ({ ...r, dead: v as VriDeadRule }))}
          options={[
            { value: 'none', label: 'Live only' },
            { value: 'full', label: 'Live + reported dead' },
            { value: 'shelf', label: 'Live + dead on the PG shelf-life scenario' },
          ]}
        />
      </FormField>
      <NumberField
        label="Youngest stand counted"
        unit="years"
        value={rules.minAge}
        min={0}
        max={300}
        step={10}
        onValueChange={(minAge) => setRules((r) => ({ ...r, minAge }))}
      />
      {rules.dead === 'shelf' && (
        <NumberField
          label="Assessment year (shelf life)"
          value={rules.asOfYear}
          min={2000}
          max={2100}
          step={1}
          onValueChange={(asOfYear) => setRules((r) => ({ ...r, asOfYear }))}
        />
      )}
      <p className="text-2xs text-muted-foreground">
        VRI&apos;s LIVE_STAND_VOLUME fields are net of decay, waste and breakage: no second deduction is applied. A
        utilization is a minimum DBH, not a top diameter. Ground the inventory leaves without a value is missing, never
        zero, and dead volume left unreported makes a partial sum.
      </p>
    </div>
  )
}

const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1 })

/** Field plots or measured trees: how they compile, and what they say about the area. */
function FieldSection({ state }: { state: TimberVolumeState }) {
  const { field, fieldOptions: o, setFieldOptions, fieldCompiled, fieldPlots } = state
  if (!field)
    return (
      <p
        className="rounded-md border border-dashed p-1.5 text-2xs text-muted-foreground"
        data-testid="timber-volume-field-empty"
      >
        <strong>Field plots or measured trees</strong> (CSV, added with the area&apos;s files): trees with plot,
        species, DBH and height are compiled with BC&apos;s taper equations; a plot and m³/ha column is used as is.
        Plots laid out at random in the area give a total with its sampling error, and correct a map.
      </p>
    )
  const trees = field.file.kind === 'trees' ? field.file : null
  const plots = fieldPlots?.plots ?? []
  const missing = fieldCompiled?.plots.reduce((s, p) => s + p.missing, 0) ?? 0
  return (
    <section className="space-y-1.5 rounded-md border p-1.5" data-testid="timber-volume-field">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">Field plots</h3>
          <p className="truncate text-2xs text-muted-foreground" title={field.name}>
            {field.name}: {trees ? `${trees.trees.length} trees in ` : ''}
            {plots.length} plots
            {field.file.skipped ? ` · ${field.file.skipped} rows without values skipped` : ''}
          </p>
        </div>
        <Button size="icon-2xs" variant="ghost" aria-label="Remove the field file" onClick={() => state.setField(null)}>
          <X className="size-3.5" />
        </Button>
      </div>
      {trees ? (
        <>
          <div className="grid grid-cols-2 gap-1.5">
            <FormField label="Plot design">
              <StyledSelect
                value={o.design.kind}
                disabled={!!trees.perHaColumn}
                onValueChange={(kind) =>
                  setFieldOptions((x) => ({
                    ...x,
                    design: kind === 'prism' ? { kind: 'prism', baf: 5 } : { kind: 'fixed', areaHa: 0.04 },
                  }))
                }
                options={[
                  { value: 'fixed', label: 'Fixed area' },
                  { value: 'prism', label: 'Prism (BAF)' },
                ]}
              />
            </FormField>
            {o.design.kind === 'fixed' ? (
              <NumberField
                label="Plot area"
                unit="ha"
                value={o.design.areaHa}
                min={0.001}
                max={1}
                step={0.005}
                disabled={!!trees.perHaColumn}
                onValueChange={(areaHa) => setFieldOptions((x) => ({ ...x, design: { kind: 'fixed', areaHa } }))}
              />
            ) : (
              <NumberField
                label="BAF"
                unit="m²/ha"
                value={o.design.baf}
                min={0.5}
                max={40}
                step={0.5}
                disabled={!!trees.perHaColumn}
                onValueChange={(baf) => setFieldOptions((x) => ({ ...x, design: { kind: 'prism', baf } }))}
              />
            )}
            <FormField label="BEC zone (where a tree gives none)">
              <StyledSelect
                value={o.bec}
                onValueChange={(bec) => setFieldOptions((x) => ({ ...x, bec }))}
                options={TAPER_BEC_ZONES.map((z) => ({ value: z, label: z }))}
              />
            </FormField>
            <FormField label="Smallest merchantable DBH">
              <StyledSelect
                value={String(o.minDbhCm)}
                onValueChange={(v) => setFieldOptions((x) => ({ ...x, minDbhCm: Number(v) }))}
                options={['12.5', '17.5', '22.5'].map((v) => ({ value: v, label: `${v} cm` }))}
              />
            </FormField>
          </div>
          <CheckboxField
            label="Estimate missing heights from this file's measured trees"
            checked={o.estimateHeights}
            onCheckedChange={(estimateHeights) => setFieldOptions((x) => ({ ...x, estimateHeights }))}
          />
          {fieldCompiled?.heights && fieldCompiled.heights.filled > 0 && (
            <p className="text-2xs text-muted-foreground" data-testid="timber-volume-field-heights">
              {fieldCompiled.heights.filled} heights estimated from a Curtis curve, ln(H − 1.3) = a + b/DBH, fitted to
              measured trees by species group (
              {fieldCompiled.heights.curves.map((c) => `${c.group}: ${c.n}`).join(', ')}). Each is marked in the export.
            </p>
          )}
          {trees.clusterColumn && (
            <p className="text-2xs text-warning" data-testid="timber-volume-field-clusters">
              Plots are subplots of clusters ({trees.clusterColumn}). Each subplot counts as its own plot here, so the
              interval is too narrow: subplots of one cluster are not independent. A cluster design is planned
              (docs/forestry-timber-volume-next-methods.md).
            </p>
          )}
          {trees.perHaColumn && (
            <p className="text-2xs text-muted-foreground">
              Each tree&apos;s expansion is read from {trees.perHaColumn}, so nested subplots and plot weights count as
              designed.
            </p>
          )}
          {missing > 0 && (
            <p className="text-2xs text-warning">
              {missing} live trees have no volume (no height, or no equation for their species or zone): those plots
              read low. Heights are never guessed.
            </p>
          )}
        </>
      ) : (
        <FormField label="The plot volumes measure">
          <StyledSelect
            value={o.plotQuantity}
            onValueChange={(v) => setFieldOptions((x) => ({ ...x, plotQuantity: v as VolumeQuantity }))}
            options={(['unknown', 'net-inventory', 'gross-merchantable', 'gross-stem'] as const).map((value) => ({
              value,
              label: QUANTITY_LABELS[value],
            }))}
          />
        </FormField>
      )}
      {fieldCompiled && fieldCompiled.plots.length > 0 && (
        <details className="text-2xs">
          <summary className="cursor-pointer">Plots compiled</summary>
          <TableFrame className="mt-1">
            <EngineeringTable compact className="table-fixed" aria-label="Compiled field plots">
              <thead>
                <tr>
                  <ColumnHeader label="Plot" className="text-left" />
                  <ColumnHeader label="Trees" />
                  <ColumnHeader label="Stems/ha" />
                  <ColumnHeader label="Merch m³/ha" />
                </tr>
              </thead>
              <tbody>
                {fieldCompiled.plots.map((p) => (
                  <tr key={p.id}>
                    <td className="truncate text-left" title={p.id}>
                      {p.id}
                    </td>
                    <td>{p.trees}</td>
                    <td>{n1(p.stemsHa)}</td>
                    <td>{n1(p.merchM3ha)}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
        </details>
      )}
      {state.fieldNotes.map((n) => (
        <p key={n} className="text-2xs text-muted-foreground">
          {n}
        </p>
      ))}
      <p className="text-2xs text-muted-foreground">
        The interval assumes the plots are a simple random or systematic sample of the area. Plots placed by choice, or
        a cruise with strata, need their own design weights.
      </p>
    </section>
  )
}
