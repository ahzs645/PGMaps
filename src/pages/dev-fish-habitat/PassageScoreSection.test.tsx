import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { PassageScoreSection } from './PassageScoreSection'

provideWindowTimers()

const text = (node: ReactTestInstance): string =>
  node.children.map((c) => (typeof c === 'string' ? c : text(c))).join('')

describe('PassageScoreSection', () => {
  it('scores a crew’s measurements as the province does, and fpr’s first fix', () => {
    let view: ReturnType<typeof create>
    act(() => {
      view = create(<PassageScoreSection />)
    })
    const root = view!.root
    const input = (label: string) =>
      root.findAll((n) => n.type === 'label' && text(n).startsWith(label))[0].findByType('input')
    const set = (label: string, value: string) => {
      act(() => input(label).props.onChange({ target: { value } }))
      act(() => input(label).props.onBlur?.({ target: { value } }))
    }
    const final = () => text(root.findByProps({ 'data-testid': 'passage-final' }))
    // Nothing measured: every score at its moderate band but length (3 + 5 + 5 + 5 + 0).
    expect(final()).toBe('18 · Potential')
    // A 0.9 m pipe under a 2.76 m channel (ratio 3.07: 6), 20 m long (3), unembedded (10), 0.2 m drop (5), 2 % (5).
    set('Diameter or span', '0.9')
    set('Length', '20')
    set('Outlet drop', '0.2')
    set('Culvert slope', '2')
    set('Channel width downstream', '2.76')
    act(() => root.findAll((n) => n.props.label === 'Embedded')[0].props.onChange({ target: { value: 'no' } }))
    expect(final()).toBe('29 · Barrier')
    // fpr: a channel 2 m wide or more takes an open-bottom structure, 15 m under fill of 3 m or less.
    expect(text(root)).toContain('Replace with New Open Bottom Structure, 15 m')
    act(() => view!.unmount())
  })
})
