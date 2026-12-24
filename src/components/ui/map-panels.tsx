import { useContext, useEffect, useState, type ComponentProps } from 'react'
import { SectionOpenReporterContext } from './section-open-reporter'
import {
  MapLegendPanel as ToolkitLegendPanel,
  MapLegendSection as ToolkitLegendSection,
  StatGrid as ToolkitStatGrid,
  StatTile as ToolkitStatTile,
  SidebarSection as ToolkitSidebarSection,
  CollapsibleSection as ToolkitCollapsibleSection,
  MapSidebarShell as ToolkitMapSidebarShell,
  type MapSidebarShellProps as ToolkitMapSidebarShellProps,
} from '@pgmaps/geo-toolkit/ui/map-panels'
import { cn } from '@/lib/utils'
import { DatasetInfo, type DatasetInfoRecord } from '@/components/DatasetInfo'
export * from '@pgmaps/geo-toolkit/ui/map-panels'

// Older pages use the same tiles through the map-panel exports.
export function StatGrid({ className, ...props }: ComponentProps<typeof ToolkitStatGrid>) {
  return <ToolkitStatGrid {...props} className={cn('pg-stat-tiles', className)} />
}
export function StatTile({ className, ...props }: ComponentProps<typeof ToolkitStatTile>) {
  return <ToolkitStatTile {...props} className={cn('pg-stat-tile', className)} />
}

type MapSidebarShellProps = ToolkitMapSidebarShellProps & { dataset?: DatasetInfoRecord }
export function MapSidebarShell({ dataset, metadata, ...props }: MapSidebarShellProps) {
  return (
    <ToolkitMapSidebarShell
      {...props}
      metadata={metadata ?? (dataset ? <DatasetInfo dataset={dataset} /> : undefined)}
    />
  )
}

/**
 * Expose the same section names and disclosure controls to the workspace tool finder. Under a
 * `SectionOpenReporterContext` the section also reports whether it is open; it then holds its own
 * open state (still following `open` when given), which is the toolkit's behaviour made visible.
 */
export function CollapsibleSection(props: ComponentProps<typeof ToolkitCollapsibleSection>) {
  const report = useContext(SectionOpenReporterContext)
  const label = typeof props.label === 'string' ? props.label : undefined
  const [ownOpen, setOwnOpen] = useState(props.defaultOpen ?? false)
  const open = props.open ?? ownOpen
  useEffect(() => {
    if (!report || !label) return
    report(label, open)
    return () => report(label, false)
  }, [report, label, open])
  const followed = report && label
  return (
    <ToolkitCollapsibleSection
      {...props}
      {...(followed
        ? {
            open,
            onOpenChange: (next: boolean) => {
              setOwnOpen(next)
              props.onOpenChange?.(next)
            },
          }
        : {})}
      toggleProps={{
        ...props.toggleProps,
        'data-workflow-section': typeof props.label === 'string' ? props.label : undefined,
      }}
    />
  )
}

export function SidebarSection(props: ComponentProps<typeof ToolkitSidebarSection>) {
  return (
    <ToolkitSidebarSection
      tabIndex={-1}
      data-workflow-section={typeof props.title === 'string' ? props.title : undefined}
      {...props}
    />
  )
}

/**
 * As wide as its content on a phone too. The toolkit's `md` is already that on a wide page (12 to 18 rem), but held
 * a phone's legend at the full 18 rem, most of the map, however short its labels.
 */
const FIT_ON_PHONES =
  'w-auto max-w-[min(18rem,calc(100%_-_1rem))] [&:not([data-collapsed])]:min-w-[min(12rem,calc(100%_-_1rem))]'

export function MapLegendPanel({ width = 'md', className, ...props }: ComponentProps<typeof ToolkitLegendPanel>) {
  return <ToolkitLegendPanel {...props} width={width} className={cn(width === 'md' && FIT_ON_PHONES, className)} />
}

// The rule is adjacent-sibling based so a hidden first group leaves no divider.
export function MapLegendSection({ className, ...props }: ComponentProps<typeof ToolkitLegendSection>) {
  return (
    <ToolkitLegendSection
      data-legend-section=""
      {...props}
      className={cn(
        '[&+[data-legend-section]]:border-t [&+[data-legend-section]]:border-border [&+[data-legend-section]]:pt-2',
        className,
      )}
    />
  )
}
