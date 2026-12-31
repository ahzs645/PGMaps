import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'

import { optionalString, requiredString, resolveNamedIndex, useWebMCPTools, type WebMCPTool } from './webmcp'

it('revokes even a retained tool callback when a private selection closes', async () => {
  const registered: WebMCPTool[] = []
  vi.stubGlobal('document', {
    modelContext: {
      registerTool: async (tool: WebMCPTool) => {
        registered.push(tool)
      },
    },
  })
  const execute = vi.fn(() => 'survey')
  function Selection() {
    useWebMCPTools([{ name: 'inspect', description: 'Read the current survey', inputSchema: {}, execute }])
    return null
  }
  let renderer: ReactTestRenderer | undefined
  try {
    await act(() => {
      renderer = create(createElement(Selection))
    })
    const retained = registered.at(-1)!
    const options = { signal: new AbortController().signal }
    expect(await retained.execute({}, options)).toBe('survey')
    await act(() => renderer?.unmount())
    renderer = undefined
    await expect(retained.execute({}, options)).rejects.toMatchObject({ name: 'AbortError' })
    expect(execute).toHaveBeenCalledTimes(1)
  } finally {
    await act(() => renderer?.unmount())
    vi.unstubAllGlobals()
  }
})

describe('WebMCP input helpers', () => {
  it('trims and validates required strings', () => {
    expect(requiredString({ scene: '  Two  ' }, 'scene')).toBe('Two')
    expect(() => requiredString({}, 'scene')).toThrow('scene must be a non-empty string')
  })

  it('keeps an empty optional string so a filter can be cleared', () => {
    expect(optionalString({ query: '  ' }, 'query')).toBe('')
    expect(optionalString({}, 'query')).toBeUndefined()
  })

  it('resolves scenes by one-based number, exact title, or unique partial text', () => {
    const scenes = [
      { label: 'Opening', title: 'A provincial view' },
      { label: 'North', title: 'Where the north begins' },
    ]
    expect(resolveNamedIndex(scenes, '2', 'scene')).toBe(1)
    expect(resolveNamedIndex(scenes, 'Opening', 'scene')).toBe(0)
    expect(resolveNamedIndex(scenes, 'north begins', 'scene')).toBe(1)
    expect(() => resolveNamedIndex(scenes, 'missing', 'scene')).toThrow('Available scenes')
  })
})
