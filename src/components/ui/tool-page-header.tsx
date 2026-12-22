import { ToolPageHeader as ToolkitPageHeader, type ToolPageHeaderProps } from '@pgmaps/geo-toolkit/ui/tool-page-header'
import { cn } from '@/lib/utils'

export type { ToolPageHeaderProps }

/** The toolkit's page head with its way back, an arrow (`PageBackLink`), left of the title instead of on a line above. */
export function ToolPageHeader({ className, ...props }: ToolPageHeaderProps) {
  return (
    <ToolkitPageHeader
      {...props}
      className={cn(props.back && 'flex items-start gap-1 [&>a]:-ml-2 [&>header]:min-w-0 [&>header]:flex-1', className)}
    />
  )
}
