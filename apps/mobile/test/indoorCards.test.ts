/** Exercise the two Field cards and the bindings sent to the native picker, speech and buttons. */
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { tripGuide } from '@/pages/dev-indoor-maps/tripGuide'
import { spokenCue } from '@/pages/dev-indoor-maps/routeHelp'
import type { StepButtonsProps } from '../src/components/native/StepButtons.types'
import type { Level, Trip } from '../src/indoor/model'
import { ManeuverCard, TripCard } from '../src/indoor/TripCards'

const native = vi.hoisted(() => ({
  wrap: ({ children }: { children?: ReactNode }) => children ?? null,
  empty: () => null,
  scale: 1,
  press: new Map<string, () => void>(),
  announce: vi.fn(),
  floors: new Map<string, Level>(),
  picker: vi.fn<(props: { selectedValue: Level; onValueChange(level: Level): void }) => void>(),
  steps: vi.fn((_props: StepButtonsProps) => 'arrows'),
}))
vi.mock('react-native', () => ({
  Text: native.wrap,
  View: native.wrap,
  Pressable: native.wrap,
  useWindowDimensions: () => ({ fontScale: native.scale }),
  AccessibilityInfo: { announceForAccessibility: native.announce },
  StyleSheet: { create: (styles: object) => styles },
}))
vi.mock('expo-symbols', () => ({ SymbolView: native.empty }))
vi.mock('../src/components/theme', () => ({ useMapTheme: () => ({}) }))
vi.mock('../src/components/Glass', () => ({ Glass: native.wrap }))
vi.mock('../src/components/MapChrome', () => ({ RoundButton: native.empty }))
vi.mock('../src/components/native/StepButtons', () => ({ StepButtons: native.steps }))
vi.mock('@expo/ui', () => ({
  Host: native.wrap,
  Row: ({ children }: { children: ReactNode }) => createElement('div', { id: 'row' }, children),
  Column: ({ children }: { children: ReactNode }) => createElement('div', { id: 'stack' }, children),
  Spacer: native.empty,
  Button({ label, onPress }: { label: string; onPress(): void }) {
    native.press.set(label, onPress)
    return label
  },
  Picker: Object.assign(
    (props: { children: ReactNode; selectedValue: Level; onValueChange(level: Level): void }) => {
      native.picker(props)
      return props.children
    },
    {
      Item({ label, value }: { label: string; value: Level }) {
        native.floors.set(label, value)
        return null
      },
    },
  ),
}))

const steps = [
  { message: 'Take the lift to Floor 3', floor: '2' as const, metres: 0 },
  { message: 'Arrive at 10-3012', floor: '3' as const, metres: 0 },
]
const guide = tripGuide(steps)
guide[0].landings = [
  { level: '2', label: 'Floor 2' },
  { level: '3', label: 'Floor 3' },
]
guide[0].lift = 'Lift 10 West'
const trip: Trip = { steps, guide, notices: [], warnings: [], distance: '0 m', extent: [], link: '' }

beforeEach(() => {
  vi.clearAllMocks()
  native.scale = 1
  native.floors.clear()
  native.press.clear()
})

for (const size of ['tall', 'short', 'large text']) {
  it('keeps the landing, speech and recovery actions available in the ' + size + ' layout', () => {
    const compact = size !== 'tall'
    native.scale = size === 'large text' ? 2 : 1
    const previewFloor = vi.fn()
    const help = vi.fn()
    const next = vi.fn()
    const details = renderToStaticMarkup(
      createElement(ManeuverCard, {
        trip,
        compact,
        level: '2',
        index: 0,
        previewFloor,
        overview: vi.fn(),
      }),
    )
    expect(details).toContain('Lift 10 West')
    expect(native.picker.mock.calls[0][0].selectedValue).toBe('2')
    expect([...native.floors]).toEqual([
      ['Preview Floor 2', '2'],
      ['Preview Floor 3', '3'],
    ])
    native.picker.mock.calls[0][0].onValueChange('3')
    expect(previewFloor).toHaveBeenCalledWith('3')
    const actions = {
      trip,
      compact,
      index: 0,
      steps: vi.fn(),
      revealCue: vi.fn(),
      help,
      returnTrip: vi.fn(),
      previous: vi.fn(),
      next,
    }
    const text = renderToStaticMarkup(createElement(TripCard, actions))
    expect(text).toContain('Step 1 of 2')
    expect(text).toContain(
      native.scale === 2
        ? 'arrows<div id="stack">I’m lostRepeatReport</div>'
        : '<div id="row">I’m lostRepeatReport</div>arrows',
    )
    native.press.get('Repeat')!()
    expect(actions.revealCue).toHaveBeenCalledOnce()
    expect(native.announce).toHaveBeenCalledWith(spokenCue(guide, 0))
    native.press.get('I’m lost')!()
    native.press.get('Report')!()
    expect(help.mock.calls).toEqual([['sign'], ['report']])
    expect(next).not.toHaveBeenCalled()
    expect(native.steps.mock.calls[0][0]).toMatchObject({ first: true, last: false })
    native.steps.mock.calls[0][0].onNext()
    expect(next).toHaveBeenCalledOnce()

    native.press.clear()
    renderToStaticMarkup(createElement(TripCard, { ...actions, index: 1 }))
    expect(native.steps.mock.calls.at(-1)![0]).toMatchObject({ first: false, last: true })
    expect(native.press.has('I’m lost')).toBe(false)
    native.press.get('Return')!()
    expect(actions.returnTrip).toHaveBeenCalledOnce()
  })
}
