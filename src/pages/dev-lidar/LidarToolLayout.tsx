import { useState, type CSSProperties, type ElementType, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  Cylinder,
  GitCompareArrows,
  Columns2,
  FolderCog,
  Grid3x3,
  Layers3,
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
import type { MapTableController } from '@/components/map/useMapTable'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { MOBILE_COLLAPSED_VISIBLE_HEIGHT } from '@pgmaps/geo-toolkit/workspace/sheet-math'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { RibbonPaneColumns, RibbonPaneHost } from '@/components/interfaces/RibbonTaskPane'
import { AppSelect } from '@/components/ui/select'
import { useLidarFrame, type LidarFrame } from './lidarFrame'
import { LIDAR_BASE, LIDAR_TOOLS, type LidarToolId } from './workspaceTools'

export { LidarFrameProvider, type LidarFrame } from './lidarFrame'

export const LIDAR_TOOL_ICONS: Record<LidarToolId, ElementType> = {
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

/** Switches tool. The basemap is chosen in the map's Layers (`LidarLayersControl`), as on the app's other maps. */
function LidarToolSwitcher({ frame }: { frame: LidarFrame }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2">
      <AppSelect
        className="min-w-0 flex-1"
        triggerAriaLabel="LiDAR tool"
        value={frame.toolId}
        onValueChange={(value) => frame.openTool(value as LidarToolId)}
        options={LIDAR_TOOLS.map((tool) => ({ value: tool.id, label: tool.title }))}
      />
    </div>
  )
}

/**
 * The frame every `/dev/lidar` tool shares: the app's `MapSectionLayout` (resizable desktop
 * sidebar with its edge toggle, the phone bottom sheet, the docked table) with one sidebar
 * header naming the tool, a way back to the LiDAR library, and the tool picker.
 *
 * `metadata` sits under the header and does not scroll (tabs, a view switch); `sidebar` is the
 * scrolling body. `children` fill the map pane, which is positioned, so overlays can float.
 */
export function LidarToolLayout({
  toolId,
  title,
  subtitle,
  metadata,
  sidebar,
  children,
  table,
  sidebarRef,
  sidebarOpen,
  onSidebarOpenChange,
  collapseSheetKey,
  mobilePeekSubtitle,
  label,
  reserveMobileSheet = false,
}: {
  toolId: LidarToolId
  title?: string
  subtitle?: ReactNode
  metadata?: ReactNode
  sidebar: ReactNode
  children: ReactNode
  table?: MapTableController
  /** A marker inside the sidebar root, for finding its scroll port (`parentElement`). */
  sidebarRef?: Ref<HTMLSpanElement>
  /** Controls the desktop sidebar; omit both to let the layout own it. */
  sidebarOpen?: boolean
  onSidebarOpenChange?: (open: boolean) => void
  /** Change it to fold the phone sheet down to its peek, e.g. after choosing something on the map. */
  collapseSheetKey?: number
  mobilePeekSubtitle?: ReactNode
  /** Names the map pane for assistive technology. */
  label?: string
  /**
   * Keeps the folded phone sheet off the bottom of the pane, for tools that stack a pane under
   * the map (the tree inspector, a transect). A map alone runs under the sheet, as elsewhere.
   */
  reserveMobileSheet?: boolean
}) {
  const frame = useLidarFrame()
  const tool = LIDAR_TOOLS.find((item) => item.id === toolId)
  const [width, setWidth] = useState(360)
  // The Layers pane measures the space left beside the LiDAR sidebar before it docks.
  const [paneSlot, setPaneSlot] = useState<HTMLDivElement | null>(null)
  const [paneDocked, setPaneDocked] = useState(false)
  const heading = title ?? tool?.title ?? 'LiDAR'
  const sidebarNode = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      icon={LIDAR_TOOL_ICONS[toolId] ?? Layers3}
      title={heading}
      subtitle={subtitle ?? tool?.description}
      hideTitleOnMobile
      scrollClassName="overscroll-contain"
      back={
        frame ? (
          <Button variant="ghost" size="icon-field" asChild>
            <Link to={LIDAR_BASE} aria-label="All LiDAR tools" title="All LiDAR tools">
              <ArrowLeft className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        ) : undefined
      }
      metadata={
        <>
          {sidebarRef && <span ref={sidebarRef} hidden />}
          {frame && <LidarToolSwitcher frame={frame} />}
          {metadata}
        </>
      }
    >
      {sidebar}
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebarNode}
      table={table}
      desktopSidebarWidth={width}
      onDesktopSidebarWidthChange={setWidth}
      showDesktopSidebar={sidebarOpen}
      onToggleDesktopSidebar={onSidebarOpenChange ? () => onSidebarOpenChange(!sidebarOpen) : undefined}
      mobilePeekTitle={heading}
      mobilePeekSubtitle={mobilePeekSubtitle ?? 'LiDAR · drag up for controls'}
      mobileSnapTo={collapseSheetKey ? 'collapsed' : undefined}
      mobileSnapKey={collapseSheetKey}
    >
      <div
        className={cn(
          // The tools' toolbars, profiles and tables sit beside their maps, not on them: paint
          // them as map chrome (white beside the white sidebar, the card under a theme) rather
          // than letting the map surround's tint show through.
          'absolute inset-0 flex min-h-0 flex-col overflow-hidden bg-background',
          reserveMobileSheet && 'max-md:pb-[calc(var(--lidar-sheet-peek)_+_env(safe-area-inset-bottom,0px))]',
        )}
        style={{ '--lidar-sheet-peek': `${MOBILE_COLLAPSED_VISIBLE_HEIGHT}px` } as CSSProperties}
        aria-label={label}
        data-lidar-workspace
        data-map-chrome
      >
        <RibbonPaneHost.Provider value={{ slot: paneSlot, docked: paneDocked, onDockChange: setPaneDocked }}>
          <RibbonPaneColumns
            viewsLabel="LiDAR map"
            docked={paneDocked}
            storageKey="pgmaps-lidar-task-column"
            slotRef={setPaneSlot}
          >
            <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">{children}</div>
          </RibbonPaneColumns>
        </RibbonPaneHost.Provider>
      </div>
    </MapSectionLayout>
  )
}
