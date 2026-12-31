import { useState, type ReactNode } from 'react'
import { Button, type ButtonProps } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'

/** A button that opens its content in a dialog, where a fold would lengthen the page. Mounted only while open. */
export function Opens({
  label,
  title = label,
  icon,
  size = 'lg',
  children,
  ...button
}: Omit<ButtonProps, 'children' | 'size' | 'onClick'> & {
  label: string
  title?: string
  icon?: ReactNode
  size?: 'md' | 'lg' | 'xl'
  children: ReactNode | ((close: () => void) => ReactNode)
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <Button size="sm" variant="outline" aria-haspopup="dialog" {...button} onClick={() => setOpen(true)}>
        {icon}
        {label}
      </Button>
      {open && (
        <PanelDialog title={title} size={size} onClose={close}>
          <div className="text-sm">{typeof children === 'function' ? children(close) : children}</div>
        </PanelDialog>
      )}
    </>
  )
}
