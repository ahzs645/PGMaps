import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { useWorkspaceThemeClass } from './workspace-theme'

const workspace = vi.hoisted(() => ({ value: null as { theme: string } | null }))
vi.mock('@pgmaps/geo-toolkit/workspace/workspace-context', () => ({ useWorkspace: () => workspace.value }))

const Probe = () => <i className={useWorkspaceThemeClass()} />
const classIn = (value: typeof workspace.value) => {
  workspace.value = value
  let view: ReactTestRenderer
  act(() => {
    view = create(<Probe />)
  })
  return view!.root.findByType('i').props.className
}

describe('useWorkspaceThemeClass', () => {
  it('carries only a dark workspace over to what opens outside it', () => {
    expect(classIn({ theme: 'dark' })).toBe('dark')
    // Light is the default a workspace has when it sets none, so the page's own theme has to hold.
    expect(classIn({ theme: 'light' })).toBe('')
    expect(classIn(null)).toBe('')
  })
})
