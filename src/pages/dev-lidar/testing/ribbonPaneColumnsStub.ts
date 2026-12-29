import type { ReactNode } from 'react'

/**
 * `RibbonTaskPane` with its columns reduced to their content: `RibbonPaneColumns` measures the window
 * (`useMediaQuery`) to dock the Layers pane, which the interaction tests' renderer does not have. Use with
 * `vi.mock('@/components/interfaces/RibbonTaskPane', ribbonPaneColumnsStub)`.
 */
export async function ribbonPaneColumnsStub(importOriginal: () => Promise<unknown>) {
  const actual = (await importOriginal()) as Record<string, unknown>
  return { ...actual, RibbonPaneColumns: ({ children }: { children: ReactNode }) => children }
}
