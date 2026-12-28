import { useEffect, useState, type ReactNode } from 'react'
import type { InterfacePreferences } from './interfacePreference'
import type { OpenedInterface } from './stepTool'
import { WorkspaceKitProvider, type WorkspaceKit } from './workspaceKit'

/** Reads a tool's layout file, then opens it in the interface a link names, the last one chosen, or Ribbon. */
export function StepToolGate<L extends { id: string }>({
  tool,
  children,
}: {
  tool: {
    title: string
    kit: WorkspaceKit
    load: (signal: AbortSignal) => Promise<{ layouts: L[]; fallback: boolean }>
    preferences: InterfacePreferences
  }
  children: (opened: OpenedInterface<L>) => ReactNode
}) {
  const [opened, setOpened] = useState<OpenedInterface<L> | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    void tool.load(controller.signal).then(({ layouts, fallback }) => {
      if (controller.signal.aborted) return
      const { initialInterfaceId, readStoredInterface } = tool.preferences
      const id = initialInterfaceId(layouts, window.location.search, readStoredInterface())
      setOpened({
        layouts,
        initialInterface: layouts.find((l) => l.id === id) ?? layouts[0],
        layoutsFallback: fallback,
      })
    })
    return () => controller.abort()
  }, [tool])
  return (
    <div className="h-full">
      {opened ? (
        <WorkspaceKitProvider kit={tool.kit}>{children(opened)}</WorkspaceKitProvider>
      ) : (
        <p className="p-6" role="status">
          Opening {tool.title}…
        </p>
      )}
    </div>
  )
}
