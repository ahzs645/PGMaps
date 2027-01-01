import { AppSelect } from '@/components/ui/select'
import type { LidarToolId } from '../workspaceTools'
import { STAND_VIEWS, type StandViewId } from './views'

const OPTIONS = STAND_VIEWS.map((view) => ({ value: view.id, label: view.label }))

/** Which side panel the stand map shows. The map and the layers turned on in its list stay. */
export function StandViewPicker({ view, openTool }: { view: StandViewId; openTool: (id: LidarToolId) => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2 text-xs">
      <span className="text-muted-foreground" aria-hidden="true">
        View
      </span>
      <AppSelect
        className="min-w-0 flex-1"
        triggerAriaLabel="Stand map view"
        value={view}
        onValueChange={(value) => openTool(value as StandViewId)}
        options={OPTIONS}
      />
    </div>
  )
}
