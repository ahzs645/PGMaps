import { forwardRef } from 'react'
import { Button as ToolkitButton, type ButtonProps as ToolkitButtonProps } from '@pgmaps/geo-toolkit/ui/button'
import { cn } from '@/lib/utils'

export { buttonVariants } from '@pgmaps/geo-toolkit/ui/button'

/** Square counterparts for the toolkit's labelled controls. Keep the toolkit's height and typography. */
export const iconButtonSize = {
  '2xs': 'icon-2xs',
  xs: 'icon-xs',
  field: 'icon-field',
  sm: 'icon-sm',
  default: 'icon',
  lg: 'icon-lg',
} as const

const squareSizes = {
  'icon-field': 'field',
  'icon-sm': 'sm',
  'icon-lg': 'lg',
} as const

// A minimum leaves room for wrapped labels. Do not grow compact ribbon commands unless requested.
const touchTargets = {
  sm: 'touch:min-h-9 touch:min-w-9',
  default: 'touch:min-h-10 touch:min-w-10',
  lg: 'touch:min-h-11 touch:min-w-11',
}

export type ButtonProps = Omit<ToolkitButtonProps, 'size'> & {
  size?: ToolkitButtonProps['size'] | keyof typeof squareSizes
  touchSize?: keyof typeof touchTargets
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { size, touchSize, className, ...props },
  ref,
) {
  const square = size === 'icon-field' || size === 'icon-sm' || size === 'icon-lg'
  return (
    <ToolkitButton
      {...props}
      ref={ref}
      size={square ? squareSizes[size] : size}
      className={cn(square && 'aspect-square shrink-0 p-0', touchSize && touchTargets[touchSize], className)}
    />
  )
})
