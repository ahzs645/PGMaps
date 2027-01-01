import { useLayoutEffect, useRef, type ReactNode } from 'react'

// Mount the dialog through React so Strict Mode can safely mount it twice.
// The browser restores focus and makes the host navigation inert.
export function Modal({
  children,
  onRequestClose,
}: {
  children: ReactNode
  onRequestClose: () => void
  visible: true
  transparent: true
  animationType: 'fade'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        onRequestClose()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        margin: 0,
        padding: 0,
        border: 0,
        background: 'transparent',
        colorScheme: 'dark',
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
      }}
    >
      {children}
    </dialog>
  )
}
