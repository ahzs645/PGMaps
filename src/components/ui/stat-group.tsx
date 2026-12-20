import type { ComponentProps } from 'react'
import { StatGroup as ToolkitStatGroup } from '@pgmaps/geo-toolkit/ui/stat-group'
import { cn } from '@/lib/utils'
import './stat-group.css'

export * from '@pgmaps/geo-toolkit/ui/stat-group'

/** Use the PGMaps tile layout for summaries. Keep the toolkit's inline readouts unchanged. */
export function StatGroup({ className, ...props }: ComponentProps<typeof ToolkitStatGroup>) {
  return <ToolkitStatGroup {...props} className={cn(props.variant === 'tiles' && 'pg-stat-tiles', className)} />
}
