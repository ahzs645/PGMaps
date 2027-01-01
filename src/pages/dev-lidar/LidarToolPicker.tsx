import type { ElementType } from 'react'
import { AppSelect } from '@/components/ui/select'
import type { LidarToolId } from './workspaceTools'
import { toolEntry, TOOL_ENTRIES } from './stand/views'
import {
  Box,
  Building2,
  Cylinder,
  GitCompareArrows,
  Columns2,
  FolderCog,
  Grid3x3,
  Layers3,
  Layers2,
  Library,
  Leaf,
  ListTree,
  Mountain,
  Spline,
  TreeDeciduous,
  TreePine,
  Trees,
  Upload,
  Boxes,
} from 'lucide-react'
export const LIDAR_TOOL_ICONS: Record<LidarToolId, ElementType> = {
  explorer: Box,
  stand: Layers2,
  coverage: Grid3x3,
  data: Upload,
  catalogue: Library,
  inventory: ListTree,
  forsite: Layers3,
  volume: Cylinder,
  compare: GitCompareArrows,
  canopy: TreeDeciduous,
  maps: Columns2,
  tiles: FolderCog,
  occlusion: Boxes,
  terrain: Mountain,
  trees: TreePine,
  forestry: Trees,
  species: Leaf,
  buildings: Building2,
  transects: Spline,
}

export function LidarToolPicker({ toolId, openTool }: { toolId: LidarToolId; openTool: (id: LidarToolId) => void }) {
  return (
    <AppSelect
      className="min-w-0 flex-1"
      triggerAriaLabel="LiDAR tool"
      value={toolEntry(toolId)}
      onValueChange={(value) => openTool(value as LidarToolId)}
      options={TOOL_ENTRIES.map((tool) => ({ value: tool.id, label: tool.title }))}
    />
  )
}
