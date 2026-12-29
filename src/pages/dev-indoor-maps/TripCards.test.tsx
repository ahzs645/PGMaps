import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { swiped, TripCards } from './TripCards'
import { tripGuide } from './tripGuide'

const guide = tripGuide([
  { message: 'Leave 03-002 and turn left', metres: 59, floor: '1' },
  { message: 'Turn right at the end of the hallway', metres: 20, floor: '1' },
  { message: 'Arrive at 08-440', metres: 0, floor: '1' },
])
let view: ReactTestRenderer | undefined
afterEach(() => {
  act(() => view?.unmount())
  view = undefined
})
function open(index: number, phone = true) {
  const [show, overview, finish] = [vi.fn(), vi.fn(), vi.fn()]
  act(() => {
    view = create(<TripCards {...{ guide, index, phone, show, overview, finish }} previewFloor={vi.fn()} />)
  })
  const words = (label: string) =>
    view!.root.findAll((node) => node.type === 'button' && node.props['aria-label'] === label)
  return { show, overview, finish, words, text: JSON.stringify(view!.toJSON()) }
}

it('says in words what each button does on a phone', () => {
  const first = open(0)
  expect(first.text).toContain('Next step')
  expect(first.text).toContain('Back')
  expect(first.text).toContain('Exit')
  expect(first.words('Route overview')).toHaveLength(0)
  act(() => first.words('Next step')[0].props.onClick())
  expect(first.show).toHaveBeenCalledWith(1)
  const last = open(2)
  expect(last.text).toContain('You are there')
  act(() => last.words('Done')[0].props.onClick())
  expect(last.finish).toHaveBeenCalled()
})

it('keeps the cards of a wide screen as they were', () => {
  const { words, text } = open(1, false)
  expect(words('Route overview')).toHaveLength(1)
  expect(words('Previous step')).toHaveLength(1)
  expect(text).not.toContain('Exit')
})

it('goes on or back with a swipe, and stops at either end', () => {
  const swipe = (index: number, by: number) => {
    const { show } = open(index)
    const card = view!.root.findByProps({ 'data-testid': 'indoor-maneuver' })
    act(() => {
      card.props.onTouchStart({ touches: [{ clientX: 200, clientY: 50 }] })
      card.props.onTouchEnd({ changedTouches: [{ clientX: 200 + by, clientY: 55 }] })
    })
    return show.mock.calls.flat()
  }
  expect(swipe(1, -90)).toEqual([2])
  expect(swipe(1, 90)).toEqual([0])
  expect(swipe(0, 90)).toEqual([])
  expect(swipe(2, -90)).toEqual([])
  // A tap, or a scroll that drifts sideways.
  expect(swiped(-20, 0)).toBe(0)
  expect(swiped(-60, 80)).toBe(0)
})
