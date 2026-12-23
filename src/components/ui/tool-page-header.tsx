import type { ElementType, ReactNode } from 'react'
import {
  ToolPageHeader as ToolkitPageHeader,
  type ToolPageHeaderProps as ToolkitPageHeaderProps,
} from '@pgmaps/geo-toolkit/ui/tool-page-header'
import { InfoTip } from '@/components/ui/info-tip'
import { cn } from '@/lib/utils'

export type ToolPageHeaderProps = ToolkitPageHeaderProps & {
  /** Drawn on the title's own line, in place of a category line above it that would only repeat the title. */
  icon?: ElementType
  /** What the page is for, behind an information button after the title instead of on lines under it. */
  info?: ReactNode
}

/** The toolkit's page head with its way back, an arrow (`PageBackLink`), left of the title instead of on a line above. */
export function ToolPageHeader({ className, icon: Icon, info, title, ...props }: ToolPageHeaderProps) {
  return (
    <ToolkitPageHeader
      {...props}
      title={
        Icon || info ? (
          <span className="flex items-center gap-2">
            {Icon && <Icon className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />}
            {title}
            {info && <InfoTip label="About this page">{info}</InfoTip>}
          </span>
        ) : (
          title
        )
      }
      className={cn(props.back && 'flex items-start gap-1 [&>a]:-ml-2 [&>header]:min-w-0 [&>header]:flex-1', className)}
    />
  )
}
