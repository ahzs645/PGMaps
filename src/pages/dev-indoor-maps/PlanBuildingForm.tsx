import { ArrowLeft, MapPin, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { buildingNames } from './campusPage'
import { siteToMap, type CampusSite } from './campusSite'
import { editBuilding, planChanges, revertBuilding } from './planDraft'
import { buildingHeats, buildingUses, type BuildingFacts } from './planLayers'
import type { PlanActions } from './usePlanActions'

/** What one building is for and how it is heated. */
export function PlanBuildingForm({
  actions: { act, choose },
  desk: { plan, file },
  site,
  id,
  onMap,
}: {
  actions: PlanActions
  desk: NonNullable<PlanActions['desk']>
  site: CampusSite
  id: string
  onMap: () => void
}) {
  const { use = '', heat = '' } = plan.buildings[id] ?? {}
  const set = (patch: BuildingFacts) => act({ edit: (now) => editBuilding(now, id, patch) })
  const changed = planChanges(file, plan).buildings.some((change) => change.id === id)
  return (
    <SidebarSection className="space-y-3">
      <TextButton onClick={() => choose({})}>
        <ArrowLeft className="size-3.5" /> All buildings
      </TextButton>
      <div>
        <h3 className="text-sm font-semibold">{buildingNames[id] ?? 'Building ' + id}</h3>
        <p className="text-xs text-muted-foreground">{'Building ' + id + (changed ? ' · Changed' : '')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const rings = site.buildings.find((building) => building.id === id)?.parts.flat(2) ?? []
            choose(
              { building: id },
              rings.map((point) => siteToMap(site, point)),
            )
            onMap()
          }}
        >
          <MapPin /> Show on map
        </Button>
        {changed && (
          <Button size="sm" variant="outline" onClick={() => act({ edit: (now) => revertBuilding(now, file, id) })}>
            <Undo2 /> Put back
          </Button>
        )}
      </div>
      <SelectField
        label="What it is for"
        value={use}
        onChange={(e) => set({ use: (e.target.value || undefined) as BuildingFacts['use'] })}
      >
        <option value="">Not set</option>
        {Object.entries(buildingUses).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="How it is heated"
        value={heat}
        onChange={(e) => set({ heat: (e.target.value || undefined) as BuildingFacts['heat'] })}
      >
        <option value="">Not set</option>
        {Object.entries(buildingHeats).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
    </SidebarSection>
  )
}
