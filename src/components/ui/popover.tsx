/** The toolkit's popover, with room round what is in it: a panel says so where it wants less (`p-1` for a menu, `p-0`). */
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from 'react'
import { PopoverContent as ToolkitPopoverContent } from '@pgmaps/geo-toolkit/ui/popover'
import { cn } from '@/lib/utils'

export { Popover, PopoverAnchor, PopoverClose, PopoverTrigger } from '@pgmaps/geo-toolkit/ui/popover'

export const PopoverContent = forwardRef<
  ComponentRef<typeof ToolkitPopoverContent>,
  ComponentPropsWithoutRef<typeof ToolkitPopoverContent>
>(({ className, ...props }, ref) => (
  <ToolkitPopoverContent ref={ref} className={cn('max-w-[calc(100vw-16px)] p-3', className)} {...props} />
))
PopoverContent.displayName = 'PopoverContent'
