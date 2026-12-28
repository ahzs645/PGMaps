import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  ChevronLeft,
  Download,
  Hammer,
  Map as MapIcon,
  Redo2,
  Settings as SettingsIcon,
  Undo2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import type { ScoreBuilderExportFormat } from '../lib/exportRegions'
import { LABS_HOME_PATH } from '../lib/labs'

export interface IndexLabHeaderProps {
  /** Index Lab only: the Build / Explore view switch. */
  mode?: 'build' | 'explore'
  onSwitchToBuild?: () => void
  onSwitchToExplore?: () => void
  title: string
  description: string
  /** Index Lab only: undo/redo of the index composition. */
  history?: { onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean }
  onOpenRecipes?: () => void
  onOpenSettings?: () => void
  onExport?: (format: ScoreBuilderExportFormat) => void
  /** Which exports `onExport` offers; every format when omitted. */
  exportFormats?: readonly ScoreBuilderExportFormat[]
  /** Extra actions rendered at the end of the toolbar. */
  actions?: ReactNode
}

const EXPORT_FORMATS: Array<[ScoreBuilderExportFormat, string]> = [
  ['csv', 'Regions CSV'],
  ['geojson', 'Regions GeoJSON'],
  ['png', 'Map image (PNG)'],
  ['pdf', 'PDF report'],
]

/**
 * The single toolbar shared by the Index, Density, and Correlation labs: the way back
 * to the Labs page, then the title, then whichever actions the lab offers. In the Index Lab
 * that is the Build / Explore view toggle, undo/redo, and the Recipes / Export /
 * Settings actions; both views render it so nothing moves when swapping between them.
 */
export function IndexLabHeader({
  mode,
  onSwitchToBuild,
  onSwitchToExplore,
  title,
  description,
  history,
  onOpenRecipes,
  onOpenSettings,
  onExport,
  exportFormats,
  actions,
}: IndexLabHeaderProps) {
  return (
    // On mobile the app navbar is a fixed overlay of floating pills, so the header's
    // solid background extends up behind them instead of leaving a see-through gap.
    <header
      data-index-lab-header="true"
      className="shrink-0 border-b border-border bg-background max-md:pt-[var(--pgmaps-toolbar-top)]"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pgmaps-toolbar-inset pb-2.5 md:px-4 md:pt-2.5">
        <LabsBackLink />
        {mode && <ViewModeToggle mode={mode} onSwitchToBuild={onSwitchToBuild} onSwitchToExplore={onSwitchToExplore} />}
        <div className="hidden min-w-0 flex-1 md:block">
          <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
          <p className="line-clamp-1 text-xs text-muted-foreground">{description}</p>
        </div>

        <ResponsiveToolbar
          label="Lab actions"
          moreLabel="More lab actions"
          size="field"
          tight
          className="ml-auto min-w-0 flex-1 justify-end md:max-w-md"
          actions={[
            history && {
              id: 'undo',
              label: 'Undo',
              icon: Undo2,
              title: 'Undo (Ctrl+Z)',
              iconOnly: true,
              menuOrder: 3,
              disabled: !history.canUndo,
              onSelect: history.onUndo,
            },
            history && {
              id: 'redo',
              label: 'Redo',
              icon: Redo2,
              title: 'Redo (Shift+Ctrl+Z)',
              iconOnly: true,
              menuOrder: 2,
              disabled: !history.canRedo,
              onSelect: history.onRedo,
            },
            onOpenRecipes && {
              id: 'recipes',
              label: 'Recipes',
              ariaLabel: 'Browse recipes',
              title: 'Browse every index, project packages, and your saved indexes',
              icon: BookOpen,
              iconOrder: 0,
              menuOrder: 4,
              onSelect: onOpenRecipes,
            },
            onExport && {
              id: 'export',
              label: 'Export results',
              icon: Download,
              iconOrder: 1,
              items: EXPORT_FORMATS.filter(([format]) => !exportFormats || exportFormats.includes(format)).map(
                ([format, label]) => ({ id: format, label, onSelect: () => onExport(format) }),
              ),
            },
            onOpenSettings && {
              id: 'settings',
              label: 'Index settings',
              title: 'Index settings — methodology, model & filters, robustness',
              icon: SettingsIcon,
              iconOnly: true,
              menuOrder: 1,
              onSelect: onOpenSettings,
            },
          ]}
        />
        {actions}
        <div className="w-full min-w-0 md:hidden">
          <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
          <p className="line-clamp-1 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
    </header>
  )
}

const CYAN_ACTIVE = 'bg-cyan-500 text-white'

const LAB_VIEW_OPTIONS = [
  {
    value: 'build',
    label: 'Build',
    icon: Hammer,
    title: 'Build view — compose the index full-width',
    activeClassName: CYAN_ACTIVE,
  },
  {
    value: 'explore',
    label: 'Explore',
    icon: MapIcon,
    title: 'Explore view — map-first with the ranked regions',
    activeClassName: CYAN_ACTIVE,
  },
] as const satisfies readonly SegmentedOption<'build' | 'explore'>[]

/** Segmented Build / Explore switch shared by both modes' headers. */
export function ViewModeToggle({
  mode,
  onSwitchToBuild,
  onSwitchToExplore,
  className,
}: {
  mode: 'build' | 'explore'
  onSwitchToBuild?: () => void
  onSwitchToExplore?: () => void
  className?: string
}) {
  return (
    <SegmentedControl
      value={mode}
      options={LAB_VIEW_OPTIONS}
      onChange={(next) => {
        if (next === mode) return
        if (next === 'build') onSwitchToBuild?.()
        else onSwitchToExplore?.()
      }}
      label="Lab view"
      size="sm"
      variant="solid"
      fullWidth={false}
      className={className}
    />
  )
}

/** The way out of a lab: back to the Labs page, never sideways into another lab. */
export function LabsBackLink({ size = 'sm', className }: { size?: 'sm' | 'lg'; className?: string }) {
  return (
    <Button
      asChild
      variant="outline"
      size={size === 'lg' ? 'default' : 'field'}
      touchSize="lg"
      className={cn('shrink-0', className)}
    >
      <Link to={LABS_HOME_PATH} aria-label="Back to Labs">
        <ChevronLeft aria-hidden="true" />
        Labs
      </Link>
    </Button>
  )
}
