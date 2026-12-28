import { useMemo, useState } from 'react'
import { ClipboardCheck, Download, FolderOpen } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { useClearOfSheets } from '@/components/map/useClearOfSheets'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { Map as BaseMap, MapControls } from '@/components/ui/map'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { MapCircleLayer } from '@/components/ui/map-layers'
import {
  InlineAlert,
  KeyValueRows,
  LegendItem,
  MapLegendPanel,
  MapSidebarShell,
  SidebarSection,
} from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { downloadText } from '@/lib/download'
import { templates } from '@/lib/fieldNotes/forms'
import { addVisits, openVisits, VISIT_LISTS, type Decision, type Visit } from '@/lib/visits/visits'

const TITLE = 'Visits'
const DECISIONS: Record<Decision, { label: string; color: string }> = {
  waiting: { label: 'Waiting', color: '#e69f00' },
  accepted: { label: 'Accepted', color: '#1b7837' },
  rejected: { label: 'Rejected', color: '#64748b' },
}
const OPTIONS = (['waiting', 'accepted', 'rejected'] as const).map((value) => ({
  value,
  label: DECISIONS[value].label,
}))
const kindOf = ({ form }: Visit) => form.split('@')[0]
const formOf = (kind: string) => templates.find(({ id }) => id === kind)
const titleOf = (visit: Visit) => `${formOf(kindOf(visit))?.title ?? kindOf(visit)}, ${visit.at.slice(0, 10)}`

export default function DevVisits() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const [visits, setVisits] = useState<Visit[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const visit = visits.find(({ id }) => id === selected)
  const kinds = Object.keys(VISIT_LISTS).filter((kind) => visits.some((one) => kindOf(one) === kind))
  const waiting = visits.filter(({ decision }) => decision === 'waiting').length

  const open = async (files: File[]) => {
    const found: Visit[] = []
    const refused: string[] = []
    for (const file of files)
      try {
        const more = openVisits(await file.text())
        if (more.length) found.push(...more)
        else refused.push(`${file.name} holds no curb or tree visits.`)
      } catch {
        refused.push(`${file.name} is not a file of notes from Field or a list of visits.`)
      }
    // A decision already made is kept over the same visit read fresh from Field.
    found.sort((a, b) => Number(a.decision === 'waiting') - Number(b.decision === 'waiting'))
    setVisits((list) => addVisits(list, found))
    setProblem(refused.join(' '))
  }
  const change = (part: Partial<Visit>) =>
    setVisits((list) => list.map((one) => (one.id === selected ? { ...one, ...part } : one)))

  const data = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: visits.map((one) => ({
        type: 'Feature',
        properties: { id: one.id, title: titleOf(one), decision: one.decision },
        geometry: { type: 'Point', coordinates: one.point },
      })),
    }),
    [visits],
  )
  const subtitle = 'Read what people bring back, before it goes on a map'
  return (
    <MapSectionLayout
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      showMobilePeek
      mobilePeekTitle={TITLE}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell
          title={TITLE}
          subtitle={subtitle}
          icon={ClipboardCheck}
          density="compact"
          className={MAP_SIDEBAR_CLASS}
        >
          <SidebarSection className="space-y-3">
            <p className="text-xs leading-5 text-muted-foreground">
              Open the GeoJSON file exported from PGMaps Field, and the list kept so far if there is one. Everything
              stays in this browser, and nothing is saved until you download it.
            </p>
            <FileButton label="Notes from Field or a list of visits" accept=".json,.geojson" multiple onFiles={open}>
              <FolderOpen className="size-4" />
              Open files
            </FileButton>
            {problem && <InlineAlert tone="warning">{problem}</InlineAlert>}
          </SidebarSection>
          {visit && (
            <SidebarSection title={titleOf(visit)} className="space-y-3">
              <KeyValueRows
                variant="grid"
                rows={Object.entries(visit.answers).map(([name, answer]) => ({
                  label: formOf(kindOf(visit))?.fields.find((field) => field.id === name)?.label ?? name,
                  value: typeof answer === 'boolean' ? (answer ? 'Yes' : 'No') : String(answer),
                }))}
              />
              <SegmentedControl
                label="Decision"
                value={visit.decision}
                options={OPTIONS}
                onChange={(decision) => change({ decision })}
              />
              <FormField label="Why" htmlFor="visit-note">
                <input
                  id="visit-note"
                  className={FORM_INPUT_CLASS}
                  value={visit.note ?? ''}
                  onChange={(event) => change({ note: event.target.value || undefined })}
                />
              </FormField>
            </SidebarSection>
          )}
          {kinds.length > 0 && (
            <SidebarSection
              title="Save"
              subtitle={`${waiting} of ${visits.length} still waiting`}
              className="space-y-2"
            >
              {kinds.map((kind) => (
                <div key={kind} className="space-y-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadText(
                        `${JSON.stringify(
                          visits.filter((one) => kindOf(one) === kind),
                          null,
                          2,
                        )}\n`,
                        VISIT_LISTS[kind].split('/').at(-1)!,
                        'application/json',
                      )
                    }
                  >
                    <Download className="size-4" />
                    {formOf(kind)?.title ?? kind}
                  </Button>
                  <p className="break-all text-xs text-muted-foreground">Goes in {VISIT_LISTS[kind]}</p>
                </div>
              ))}
              <p className="text-xs leading-5 text-muted-foreground">
                Accepted visits reach the map when it is next built. Open the list kept so far before saving, or the
                visits in it are left out.
              </p>
            </SidebarSection>
          )}
          {visits.length === 0 ? (
            <ListState empty emptyLabel="No visits open." />
          ) : (
            <VirtualResultList items={visits} label="Visits" getKey={(one) => one.id} estimateSize={56}>
              {(one) => (
                <ResultRow
                  className="border-b"
                  title={titleOf(one)}
                  subtitle={one.note || DECISIONS[one.decision].label}
                  dotColor={DECISIONS[one.decision].color}
                  selected={selected === one.id}
                  onClick={() => setSelected(one.id)}
                />
              )}
            </VirtualResultList>
          )}
        </MapSidebarShell>
      }
    >
      <BaseMap
        bounds={[-122.83, 53.86, -122.72, 53.95]}
        fitBoundsOptions={{ padding: 12 }}
        controls={<MapControls position="top-right" showLocate showFullscreen />}
      >
        <Views visit={visit} />
        <MapCircleLayer
          data={data}
          color={[
            'match',
            ['get', 'decision'],
            ...OPTIONS.flatMap(({ value }) => [value, DECISIONS[value].color]),
            '#000',
          ]}
          radius={7}
          selectedId={selected}
          onFeatureClick={(id) => setSelected(String(id))}
          hoverHtml={({ title, decision }) =>
            mapTooltipHtml({ title: String(title), subtitle: DECISIONS[decision as Decision].label })
          }
        />
        <MapLegendPanel title="Visits" collapsible defaultCollapsed="mobile">
          {OPTIONS.map(({ value, label }) => (
            <LegendItem key={value} label={label} color={DECISIONS[value].color} />
          ))}
        </MapLegendPanel>
      </BaseMap>
    </MapSectionLayout>
  )
}

function Views({ visit }: { visit?: Visit }) {
  useClearOfSheets()
  useFlyToSelection(visit ? { longitude: visit.point[0], latitude: visit.point[1] } : null, { zoom: 18, mode: 'ease' })
  return null
}
