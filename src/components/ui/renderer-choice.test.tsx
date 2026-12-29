import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { RendererChoiceField } from './renderer-choice'
import { AppSelect } from './select'
import { StyledSelect } from './styled-select'

// Radix Select clears a timer through `window` when it unmounts (`src/lib/testing/windowTimers.ts`).
provideWindowTimers()

describe('choosing the renderer of a live scene', () => {
  it('offers automatic, each engine in the page’s order, then the page’s own picture, with the note under it', () => {
    const change = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <RendererChoiceField
          ownLabel="PGMaps"
          engines={[{ id: 'smartimposter', label: 'SmartImposter' }]}
          value="auto"
          onChange={change}
          note="SmartImposter needs WebGPU, which this browser does not offer."
        />,
      )
    })
    const select = view!.root.findByType(AppSelect)
    expect(select.props.options.map((option: { label: string }) => option.label)).toEqual([
      'Automatic: SmartImposter, then PGMaps',
      'SmartImposter',
      'PGMaps',
    ])
    const text = JSON.stringify(view!.toJSON())
    expect(text).toContain('Drawn by')
    expect(text).toContain('which this browser does not offer')
    act(() => view!.root.findByType(StyledSelect).props.onValueChange('own'))
    act(() => view!.root.findByType(StyledSelect).props.onValueChange('nonsense'))
    expect(change.mock.calls).toEqual([['own'], ['auto']])
    act(() => view!.unmount())
  })
})
