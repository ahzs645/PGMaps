import { useTheme } from '@/lib/theme/ThemeProvider'
import {
  DialogShell as ToolkitDialogShell,
  PanelDialog as ToolkitPanelDialog,
  type DialogShellProps,
} from '@pgmaps/geo-toolkit/ui/dialog-shell'
export * from '@pgmaps/geo-toolkit/ui/dialog-shell'
const toolbarVisibility = (hidden: boolean) =>
  window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))
export function useDialogOptions(): Pick<DialogShellProps, 'theme' | 'onOpenEffect'> {
  const { resolvedTheme } = useTheme()
  return { theme: resolvedTheme === 'dark' ? 'dark' : 'light', onOpenEffect: toolbarVisibility }
}

export function DialogShell(props: DialogShellProps) {
  const options = useDialogOptions()
  return (
    <ToolkitDialogShell
      {...props}
      theme={props.theme ?? options.theme}
      onOpenEffect={props.onOpenEffect ?? options.onOpenEffect}
    />
  )
}

export function PanelDialog(props: DialogShellProps) {
  const options = useDialogOptions()
  return (
    <ToolkitPanelDialog
      {...props}
      theme={props.theme ?? options.theme}
      onOpenEffect={props.onOpenEffect ?? options.onOpenEffect}
    />
  )
}
