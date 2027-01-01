import { useAtom } from '@effect/atom-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { buildingLooks } from './presentation'
import { buildingLookAtom } from './state/buildingLook'

/** Whether the buildings, outside and inside, have the plan's colours or their real materials, under the basemaps. */
export function BuildingLookChoice() {
  const [look, setLook] = useAtom(buildingLookAtom)
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">Buildings and floors</p>
      <SegmentedControl
        label="Buildings and floors"
        size="sm"
        value={look}
        onChange={setLook}
        options={buildingLooks}
      />
    </div>
  )
}
