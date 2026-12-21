import { forwardRef } from 'react'
import { Info } from 'lucide-react'
import { Button, type ButtonProps } from './button'
import { cn } from '@/lib/utils'

/** The shared dataset and story information trigger next to site search. */
export const ToolbarInfoButton = forwardRef<HTMLButtonElement, ButtonProps>(function ToolbarInfoButton(
  { className, ...props },
  ref,
) {
  return (
    <Button
      {...props}
      ref={ref}
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        'pointer-events-auto text-muted-foreground max-md:min-h-11 max-md:min-w-11 max-md:border max-md:bg-background/95 max-md:text-foreground max-md:shadow-lg max-md:backdrop-blur',
        className,
      )}
    >
      <Info aria-hidden="true" />
    </Button>
  )
})
