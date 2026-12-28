import { ChartNoAxesColumn, Clock3, Truck, ShieldCheck, Signpost } from 'lucide-react'
import type { Database } from 'sql.js'
import { MapOverlay } from '@/components/ui/map-panels'
import { NativeSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'

export const views = [
  { value: 'volumes', label: 'Volumes', icon: ChartNoAxesColumn },
  { value: 'rush', label: 'Rush hour', icon: Clock3 },
  { value: 'turns', label: 'Intersections', icon: Signpost },
  { value: 'vehicles', label: 'Vehicle mix', icon: Truck },
  { value: 'safety', label: 'Road safety', icon: ShieldCheck },
] as const
export type View = (typeof views)[number]['value']
export type ViewProps = { db: Database; onView: (v: View) => void }

export function ViewPicker({ view, onView }: { view: View; onView: ViewProps['onView'] }) {
  return (
    <MapOverlay className="top-[calc(var(--map-mobile-toolbar-height,0px)+0.75rem)] rounded-xl p-1 shadow-md">
      <div className="hidden min-[1120px]:block">
        <SegmentedControl<View> label="Traffic view" options={views} value={view} onChange={onView} variant="solid" />
      </div>
      <div className="min-[1120px]:hidden">
        <NativeSelect aria-label="Traffic view" value={view} onChange={(e) => onView(e.target.value as View)}>
          {views.map((v) => (
            <option key={v.value} value={v.value}>
              {v.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    </MapOverlay>
  )
}
