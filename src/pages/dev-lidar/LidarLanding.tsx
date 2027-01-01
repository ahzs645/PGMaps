import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { ArrowLeft, FolderOpen, Map } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ExplorerBarContext } from './explorerBar'
import type { LidarRouteMemory } from './LidarRoutes'
import { LidarToolLibrary } from './LidarToolLibrary'
import { LidarToolPicker } from './LidarToolPicker'
import { standReturnPath } from './stand/plots'
import { useLidarNavigation } from './useLidarNavigation'
import { LIDAR_BASE, toolPath, type LidarToolId } from './workspaceTools'

/** Library and explorer share navigation without starting the analysis map. */
export default function LidarLanding({ children }: { children?: ReactNode }) {
  const navigation = useLidarNavigation()
  const { tool } = navigation
  const memory = useOutletContext<LidarRouteMemory>()
  const { state } = useLocation()
  const navigate = useNavigate()
  const openTool = (id: LidarToolId) => {
    const mode = memory?.read()?.lastModes.get(id)
    if (mode) navigation.openMode(mode)
    else navigation.openTool(id)
  }
  useDocumentTitle(`${tool?.title ?? 'Tools'} · LiDAR · PGMaps`)
  const explorer = tool?.id === 'explorer'
  // The explorer has one bar. Until it is ready, its navigation stands in a row of its own.
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!explorer) return
    const visibility = (hidden: boolean) =>
      window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))
    visibility(true)
    return () => {
      visibility(false)
    }
  }, [explorer])
  const nav = (
    <nav
      className={'flex min-w-0 items-center gap-1 ' + (slot ? 'flex-1 lg:border-r lg:pr-2' : 'shrink-0 border-b p-2')}
      aria-label="LiDAR tools"
    >
      <Button variant="ghost" size="icon-field" className="shrink-0" asChild>
        <Link to={LIDAR_BASE} aria-label="All LiDAR tools" title="All LiDAR tools">
          <ArrowLeft aria-hidden />
        </Link>
      </Button>
      <div className="lidar-tool-picker flex min-w-0 max-w-xs flex-1 lg:w-44 lg:flex-none">
        <LidarToolPicker toolId="explorer" openTool={openTool} />
      </div>
      <Button variant="ghost" size="icon-field" className="shrink-0" asChild>
        <Link to={toolPath('data')} aria-label="Import &amp; data" title="Import &amp; data">
          <FolderOpen aria-hidden />
        </Link>
      </Button>
      {/* The plot shown is the explorer's own state, so where this leads is read when it is pressed. */}
      <Button
        variant="ghost"
        size="icon-field"
        className="shrink-0"
        aria-label="Stand map"
        title="Show this place on the stand map"
        onClick={() => navigate(standReturnPath(state, slot?.dataset.plot))}
      >
        <Map aria-hidden />
      </Button>
    </nav>
  )
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
      {explorer && (slot ? createPortal(nav, slot) : nav)}
      <ExplorerBarContext.Provider value={setSlot}>
        {children ??
          (tool ? (
            <p role="status" className="p-4 text-sm">
              Opening {tool.title}…
            </p>
          ) : (
            <LidarToolLibrary valid={navigation.valid} />
          ))}
      </ExplorerBarContext.Provider>
    </div>
  )
}
