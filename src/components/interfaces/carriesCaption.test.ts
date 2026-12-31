import { describe, expect, it } from 'vitest'
import { carriesCaption } from './WorkspaceHeader'

describe('carriesCaption', () => {
  it('keeps a header name that holds the caption the More panel shows', () => {
    expect(carriesCaption('Undo road edit', 'Undo')).toBe(true)
    expect(carriesCaption('Fullscreen Road workspace', 'Fullscreen')).toBe(true)
    expect(carriesCaption('Hide  road controls', 'Road controls')).toBe(true)
  })

  it('leaves an icon’s shorter name on the icon', () => {
    expect(carriesCaption('Projects', 'Project library')).toBe(false)
  })
})
