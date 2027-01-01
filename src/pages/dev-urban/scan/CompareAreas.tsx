import { Fragment, useMemo, useState, type FormEvent } from 'react'
import { Download, MapPinned } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { formatArea } from '@/lib/format'
import { panelToggle } from '../panels'
import type { UrbanScenario } from '../types'
import { useStudyWorker } from '../useStudyWorker'
import { areaName, comparisonSites, MAX_AREAS, MAX_AREA_NAME, type ComparisonArea } from './areas'
import { areasCsv, areasGeoJson, type AreaInput, type AreaReport } from './areaReport'
import { ComparisonRow, ComparisonTable } from './ComparisonTable'

interface Props {
  scenario: UrbanScenario
  areas: ComparisonArea[]
  onAreas(areas: ComparisonArea[]): void
  onSite(site: GeoJSON.Polygon): void
}

function NameForm({
  areas,
  editing,
  onSave,
  onCancel,
}: {
  areas: ComparisonArea[]
  editing?: ComparisonArea
  onSave(name: string): void
  onCancel?(): void
}) {
  const [name, setName] = useState(editing?.name ?? '')
  const [error, setError] = useState<string>()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    try {
      onSave(areaName(name, areas, editing))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Choose a different area name.')
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <FormField label={editing ? 'New area name' : 'Area name'} className="flex-1 basis-28" error={error}>
        <input
          className={FORM_INPUT_CLASS}
          autoFocus={!!editing}
          value={name}
          maxLength={MAX_AREA_NAME}
          onChange={(event) => {
            setName(event.target.value)
            setError(undefined)
          }}
        />
      </FormField>
      <Button size="sm" type="submit" disabled={!name.trim()}>
        {editing ? 'Save name' : 'Save area'}
      </Button>
      {onCancel && <TextButton onClick={onCancel}>Cancel</TextButton>}
    </form>
  )
}

const createAreaWorker = () => new Worker(new URL('./areas.worker.ts', import.meta.url), { type: 'module' })

export function CompareAreas({ scenario, areas, onAreas, onSite }: Props) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<ComparisonArea>()
  const [metric, setMetric] = useState('Coverage')
  const [failed, setFailed] = useState(false)
  const sites = useMemo(() => comparisonSites(areas, scenario.site), [areas, scenario.site])
  const included = sites.length === areas.length
  const input = useMemo(() => (open && areas.length ? { scenario, sites } : null), [open, areas, scenario, sites])
  const reply = useStudyWorker<AreaInput, AreaReport>(input, createAreaWorker, 'area comparison')
  const report = reply && 'result' in reply ? reply.result : null
  const incomplete = report?.some((row) => row.existingMissing || row.proposedMissing)
  const download = (format: 'csv' | 'geojson') => {
    if (!report) return
    try {
      if (format === 'csv') downloadText(areasCsv(report), 'urban-areas.csv', 'text/csv;charset=utf-8')
      else downloadText(JSON.stringify(areasGeoJson(report)), 'urban-areas.geojson', 'application/geo+json')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return (
    <CollapsibleSection
      label="Compare areas"
      icon={MapPinned}
      toggleProps={{ ...panelToggle('areas'), 'aria-label': 'Compare areas' }}
      summary={areas.length ? `${areas.length} saved` : 'Save a boundary'}
      summaryWhenCollapsedOnly
      open={open}
      onOpenChange={setOpen}
      contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
    >
      <p>
        Save the current boundary, then draw or select another in Study area. Results update with the project buildings
        and floor height. Empty areas may be outside the loaded inventory.
      </p>
      {!included &&
        (areas.length < MAX_AREAS ? (
          <NameForm areas={areas} onSave={(name) => onAreas([...areas, { name, site: scenario.site }])} />
        ) : (
          <InlineAlert>Remove a saved area to keep this boundary. You can save up to {MAX_AREAS}.</InlineAlert>
        ))}
      {areas.length > 0 && (
        <>
          {!reply ? (
            <InlineAlert loading>Comparing areas…</InlineAlert>
          ) : 'error' in reply ? (
            <InlineAlert tone="error">{reply.error}</InlineAlert>
          ) : (
            <SelectField label="Area metric" value={metric} onChange={(event) => setMetric(event.target.value)}>
              {reply.result[0].metrics.map(({ label, unit }) => (
                <option key={label} value={label}>
                  {label}
                  {unit === 'm²' ? ' (m²)' : ''}
                </option>
              ))}
            </SelectField>
          )}
          <ComparisonTable label="Area comparison" heading="Area">
            {sites.map(({ name, site, current }, index) => {
              const saved = areas.find((area) => area.site === site)
              const row = report?.[index]
              const result = row?.metrics.find((item) => item.label === metric)
              return (
                <Fragment key={name}>
                  <ComparisonRow metric={result}>
                    <span className="block font-medium text-foreground">{name}</span>
                    {current && saved && (row ? 'Current · ' : 'Current')}
                    {row && formatArea(row.areaM2)}
                    {row && (row.existingMissing > 0 || row.proposedMissing > 0) && (
                      <span className="block">Missing floors</span>
                    )}
                  </ComparisonRow>
                  {saved && (
                    <tr>
                      <td colSpan={4} className="pb-2 text-left">
                        {editing === saved ? (
                          <NameForm
                            areas={areas}
                            editing={saved}
                            onCancel={() => setEditing(undefined)}
                            onSave={(newName) => {
                              onAreas(areas.map((area) => (area === saved ? { ...saved, name: newName } : area)))
                              setEditing(undefined)
                            }}
                          />
                        ) : (
                          <div className="flex flex-wrap gap-x-3">
                            {!current && (
                              <TextButton aria-label={`Show ${name} on map`} onClick={() => onSite(site)}>
                                Show on map
                              </TextButton>
                            )}
                            <TextButton aria-label={`Rename ${name}`} onClick={() => setEditing(saved)}>
                              Rename
                            </TextButton>
                            <TextButton
                              tone="danger"
                              aria-label={`Remove ${name}`}
                              onClick={() => onAreas(areas.filter((area) => area !== saved))}
                            >
                              Remove
                            </TextButton>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </ComparisonTable>
          {incomplete && (
            <InlineAlert tone="warning">
              Areas with missing floor data show partial floor totals and no change for floor metrics.
            </InlineAlert>
          )}
          <p className="text-muted-foreground">
            Show on map changes the current study area. Each area counts the buildings inside it, including those shared
            with other areas. Downloads include all metrics.
          </p>
          <div className="flex flex-wrap gap-3">
            <TextButton aria-label="Download areas CSV" disabled={!report} onClick={() => download('csv')}>
              <Download aria-hidden className="size-3.5" />
              Areas CSV
            </TextButton>
            <TextButton aria-label="Download areas GeoJSON" disabled={!report} onClick={() => download('geojson')}>
              <Download aria-hidden className="size-3.5" />
              Areas GeoJSON
            </TextButton>
          </div>
          {failed && <InlineAlert tone="error">Could not save the comparison. Try again.</InlineAlert>}
        </>
      )}
    </CollapsibleSection>
  )
}
