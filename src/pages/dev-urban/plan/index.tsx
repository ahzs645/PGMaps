import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Building2, Pentagon, PlusSquare, RotateCcw } from 'lucide-react'
import { buildingFloorCount, groundUse, siteRectangle, summarizeBuildings } from '@pgmaps/geo-toolkit/planning'
import { Button } from '@/components/ui/button'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { CollapsibleSection, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { StickyListToolbar, useRevealBelowSticky } from '@/components/ui/sticky-list-toolbar'
import { TextButton } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { formatMeasure, formatNumber, formatPercent } from '@/lib/format'
import { BuildingColourField } from '../BuildingColourField'
import { buildingInSite } from '../study'
import {
  BUILDING_USES,
  type ColorMode,
  type SelectBuilding,
  type SiteBuilding,
  type StartDraw,
  type Study,
  type UrbanScenario,
} from '../types'
import { BuildingEditor, ChangeBadge, changeLabels } from './BuildingEditor'
import { buildingRows, designBuilding, drawPolygon, withBuilding } from './buildings'

interface PlanPanelProps {
  tools?: ReactNode
  scenario: UrbanScenario
  study: Study
  selectedId: string | null
  onSelect: SelectBuilding
  onCommit: (scenario: UrbanScenario) => boolean
  /** Propagate placement errors to the drawing toolbar so the draft remains editable. */
  onPlace?: (scenario: UrbanScenario) => void
  onDraw: StartDraw
  onStreet: () => void
  onColorMode: (mode: ColorMode) => void
  colorMode: ColorMode
  baseline: boolean
  onProposal: () => void
}

function NewBuilding({
  scenario,
  onDraw,
  onSave,
}: Pick<PlanPanelProps, 'scenario' | 'onDraw'> & {
  onSave: (building: SiteBuilding) => void
}) {
  const [width, setWidth] = useState(24)
  const [depth, setDepth] = useState(16)
  const [floors, setFloors] = useState(4)
  const [use, setUse] = useState<string>(BUILDING_USES[0])
  const begin = (tool: 'place' | 'building') =>
    onDraw({
      tool,
      onFinish(points) {
        const geometry = tool === 'place' ? siteRectangle(points[0], width, depth) : drawPolygon(points)
        onSave(designBuilding(scenario, geometry, { floors, use, heightM: null }))
      },
    })
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" touchSize="default" className="px-1" onClick={() => begin('building')}>
          <Pentagon />
          Draw footprint
        </Button>
        <Button size="sm" touchSize="default" className="px-1" variant="outline" onClick={() => begin('place')}>
          <PlusSquare />
          Place block
        </Button>
      </div>
      <CollapsibleSection
        label="New building"
        summary={`${width} × ${depth} m · ${floors} fl`}
        summaryWhenCollapsedOnly
        className="rounded-md border"
      >
        <div className="grid grid-cols-2 gap-2 px-3 pb-3">
          <NumberField
            label="Block width"
            unit="m"
            min={1}
            max={1000}
            step={0.5}
            value={width}
            onValueChange={setWidth}
          />
          <NumberField
            label="Block depth"
            unit="m"
            min={1}
            max={1000}
            step={0.5}
            value={depth}
            onValueChange={setDepth}
          />
          <NumberField
            label="Initial floors"
            min={1}
            max={300}
            value={floors}
            onValueChange={(n) => setFloors(Math.round(n))}
          />
          <SelectField label="Initial use" value={use} onChange={(event) => setUse(event.target.value)}>
            {BUILDING_USES.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </SelectField>
          <p className="col-span-2 text-xs text-muted-foreground">
            Pick the block centre on the map. Width and depth apply only to blocks.
          </p>
        </div>
      </CollapsibleSection>
    </>
  )
}

export function PlanPanel({
  tools,
  scenario,
  study,
  selectedId,
  onSelect,
  onCommit,
  onPlace,
  onDraw,
  onStreet,
  onColorMode,
  colorMode,
  baseline,
  onProposal,
}: PlanPanelProps) {
  const [query, setQuery] = useState('')
  const [changeFilter, setFilter] = useState('')
  const filter = baseline && changeFilter === 'added' ? '' : changeFilter
  const toolbar = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => buildingRows(scenario, study, baseline), [scenario, study, baseline])
  const selected = rows.find(({ building }) => building.id === selectedId)
  const buildings = baseline ? study.baseline : study.proposed
  const summary = useMemo(
    () => summarizeBuildings(buildings, study.areaM2, study.floorHeightM),
    [buildings, study.areaM2, study.floorHeightM],
  )
  const search = query.trim().toLowerCase()
  const matches = rows.filter(
    ({ building, change }) =>
      (!filter || filter === change) &&
      (!search ||
        [
          building.name,
          building.use,
          building.source,
          building.id,
          ...(building.floorUses?.map((range) => range.use) ?? []),
        ].some((value) => value?.toLowerCase().includes(search))),
  )
  useRevealBelowSticky(toolbar, detail, selected?.building.id)

  const save = (building: SiteBuilding, placement?: PlanPanelProps['onPlace']) => {
    if (baseline) return
    const next = withBuilding(scenario, building)
    if (placement) placement(next)
    else if (!onCommit(next)) return
    if (selectedId !== building.id) onSelect(building.id, true)
  }

  // Only the drawing controller and the rotation handler receive placement errors.
  const place = (building: SiteBuilding) => {
    if (!buildingInSite(building, scenario.site)) throw new Error('Keep at least part of the building inside the site.')
    save(building, onPlace)
  }

  return (
    <>
      <SidebarSection
        title="Buildings"
        icon={Building2}
        actions={
          <>
            <InfoTip label="How building totals work">
              Coverage divides the sum of footprints inside the site by site area. Floor area ratio (FAR) divides total
              floor area by site area. Building drawings show whole footprints. Filters affect only the list.
            </InfoTip>
            <TextButton onClick={onStreet}>
              Street design <ArrowRight size={14} />
            </TextButton>
          </>
        }
        className="space-y-2.5"
      >
        <StatGroup
          variant="tiles"
          columns={3}
          size="sm"
          items={[
            { label: 'In site', value: formatNumber(summary.count) },
            { label: 'Coverage', value: formatPercent(summary.coverage) },
            {
              label: 'Floor area ratio',
              shortLabel: 'FAR',
              value: formatNumber(summary.far, { maximumFractionDigits: 2, fallback: '—' }),
            },
          ]}
        />
        <p className="text-xs text-muted-foreground">
          Overlapping footprints count separately.
          {summary.estimatedFloors > 0 &&
            ` Floor estimates use ${formatMeasure(study.floorHeightM, 'm')} per floor for ${formatNumber(summary.estimatedFloors)} ${summary.estimatedFloors === 1 ? 'building' : 'buildings'}.`}
          {summary.missingFloors > 0 &&
            ` Floor area excludes ${formatNumber(summary.missingFloors)} ${summary.missingFloors === 1 ? 'building' : 'buildings'} with unknown floors and height.`}
        </p>
        <BuildingColourField value={colorMode} onChange={onColorMode} inline />
        {baseline ? (
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            Baseline is read-only.
            <Button size="sm" variant="outline" onClick={onProposal}>
              Edit proposal
            </Button>
          </div>
        ) : (
          <NewBuilding scenario={scenario} onDraw={onDraw} onSave={place} />
        )}
      </SidebarSection>
      {tools}
      <StickyListToolbar
        ref={toolbar}
        search={
          <div className="flex items-center gap-2">
            <SearchInput
              icon
              aria-label="Filter buildings"
              placeholder="Search"
              wrapperClassName="min-w-0 flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onClear={() => setQuery('')}
            />
            <SelectField
              label="Filter by change"
              hideLabel
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="">Any status</option>
              {Object.entries(changeLabels).map(([value, label]) =>
                baseline && value === 'added' ? null : (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ),
              )}
            </SelectField>
          </div>
        }
        count={`${formatNumber(matches.length)} of ${formatNumber(rows.length)} ${rows.length === 1 ? 'record' : 'records'} · Select on the map or below`}
      />
      {selected && (baseline || selected.change !== 'removed') && (
        <div ref={detail}>
          <BuildingEditor
            key={selected.building.id}
            scenario={scenario}
            row={selected}
            baseline={baseline}
            onSelect={onSelect}
            onSave={save}
            onPlace={place}
            onDraw={onDraw}
            onDelete={() => {
              if (onCommit({ ...scenario, proposed: scenario.proposed.filter(({ id }) => id !== selectedId) }))
                onSelect(null)
            }}
          />
        </div>
      )}
      <ListState
        empty={!matches.length}
        emptyLabel={rows.length ? 'No buildings match this search.' : 'No buildings intersect this site.'}
        onReset={
          query || filter
            ? () => {
                setQuery('')
                setFilter('')
              }
            : undefined
        }
      >
        <VirtualResultList
          items={matches}
          getKey={({ building }) => building.id}
          estimateSize={60}
          label="Building inventory"
        >
          {({ building, footprintM2, change }) => {
            const removed = change === 'removed' && !baseline
            const floors = buildingFloorCount(building, study.floorHeightM)
            return (
              <ResultRow
                selected={!removed && building.id === selectedId}
                title={building.name}
                subtitle={`${groundUse(building) || 'Unknown use'} · ${formatNumber(footprintM2)} m² · ${floors === null ? 'Floors unknown' : (building.floors === null ? '≈' : '') + floors + ' fl'}`}
                trailing={
                  removed ? (
                    <span className="flex items-center gap-1 text-xs">
                      <RotateCcw size={13} />
                      Restore
                    </span>
                  ) : (
                    <ChangeBadge change={change} />
                  )
                }
                aria-label={removed ? `Restore ${building.name}` : undefined}
                onClick={() => (removed ? save(building) : onSelect(building.id, true))}
              />
            )
          }}
        </VirtualResultList>
      </ListState>
    </>
  )
}
