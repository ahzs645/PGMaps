import { useAtom } from '@effect/atom-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { buildingLookAtom, buildingLooks } from './state/buildingLook'

/** Whether the closed 3D buildings have the plan's colours or their real materials, under the basemaps. */
export function BuildingLookChoice() {
  const [look, setLook] = useAtom(buildingLookAtom)
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">Building colours</p>
      <SegmentedControl label="Building colours" size="sm" value={look} onChange={setLook} options={buildingLooks} />
    </div>
  )
}
