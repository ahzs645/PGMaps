import { MoreHorizontal } from 'lucide-react'
import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { FullscreenPanel as ToolkitFullscreenPanel } from '@pgmaps/geo-toolkit/ui/fullscreen-panel'
import { Button } from '@/components/ui/button'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
export * from '@pgmaps/geo-toolkit/ui/fullscreen-panel'

type ToolkitPanelProps = ComponentProps<typeof ToolkitFullscreenPanel>

const toolbarVisibility = (hidden: boolean) =>
  window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))

/**
 * The three-dots menu in a panel's title bar: its actions, then what the panel shows. It opens as a
 * popover under the button, in place of the package's modal dialog, and closes once an action is done.
 */
function PanelOptions({ title, menuActions = [], help }: Pick<ToolkitPanelProps, 'title' | 'menuActions' | 'help'>) {
  const host = useRef<HTMLSpanElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <span ref={host} className="contents">
      <ToolbarPopover
        label={`${title} options`}
        icon={<MoreHorizontal className="size-4" aria-hidden="true" />}
        variant="ghost"
        buttonSize="field"
        align="end"
        width={288}
        onOpenChange={() => setError('')}
      >
        {(close) => (
          <div className="divide-y text-xs">
            {menuActions.length > 0 && (
              <div className="p-1">
                {menuActions.map((action) => (
                  <Button
                    key={action.id}
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    disabled={busy || action.disabled}
                    onClick={async () => {
                      const panel = host.current?.closest('section')
                      if (!panel) return
                      setBusy(true)
                      setError('')
                      try {
                        await action.onSelect(panel)
                        close()
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : 'Could not complete the action.')
                      } finally {
                        setBusy(false)
                      }
                    }}
                  >
                    <span className="min-w-0 truncate">{action.label}</span>
                  </Button>
                ))}
                {busy && (
                  <p role="status" className="px-3 py-1">
                    Preparing…
                  </p>
                )}
                {error && (
                  <p role="alert" className="px-3 py-1 text-destructive">
                    {error}
                  </p>
                )}
              </div>
            )}
            {help && <div className="p-3 leading-5 text-muted-foreground">{help}</div>}
          </div>
        )}
      </ToolbarPopover>
    </span>
  )
}

/** Supply PG Maps theme, mobile chrome policy and the options popover to the package-owned panel. */
export function FullscreenPanel({
  resizeHandle,
  children,
  actions,
  menuActions,
  help,
  ...props
}: ToolkitPanelProps & {
  resizeHandle?: ReactNode
}) {
  const { resolvedTheme } = useTheme()
  return (
    <ToolkitFullscreenPanel
      {...props}
      className={`lp-view-panel ${props.className ?? ''}`}
      actions={
        menuActions?.length || help ? (
          <>
            {actions}
            <PanelOptions title={props.title} menuActions={menuActions} help={help} />
          </>
        ) : (
          actions
        )
      }
      dialogOptions={{
        theme: resolvedTheme === 'dark' ? 'dark' : 'light',
        onOpenEffect: toolbarVisibility,
        ...props.dialogOptions,
      }}
    >
      {(fullscreen) => (
        <>
          {children(fullscreen)}
          {!fullscreen && resizeHandle}
        </>
      )}
    </ToolkitFullscreenPanel>
  )
}
