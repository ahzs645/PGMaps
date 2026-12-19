import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useShadeTime } from './SkiTerrain'

function Probe({ minutes, onRender }: { minutes: number | null; onRender: (time: number | null) => void }) {
  onRender(useShadeTime(minutes))
  return null
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useShadeTime', () => {
  it('stays null while following now, so the layer keeps its own steps of the present', () => {
    const seen: (number | null)[] = []
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Probe minutes={null} onRender={(time) => seen.push(time)} />)
    })
    expect(seen).toEqual([null])
    act(() => renderer.unmount())
  })

  it('draws the chosen minutes on today’s date and keeps one value while the minutes and day hold', () => {
    vi.useFakeTimers({ now: new Date(2027, 3, 9, 8, 0) })
    const seen: (number | null)[] = []
    const onRender = (time: number | null) => seen.push(time)
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Probe minutes={14 * 60} onRender={onRender} />)
    })
    expect(seen[0]).toBe(new Date(2027, 3, 9, 14, 0).getTime())

    vi.setSystemTime(new Date(2027, 3, 9, 8, 30))
    act(() => renderer.update(<Probe minutes={14 * 60} onRender={onRender} />))
    expect(seen[1]).toBe(seen[0])

    // The next day draws that day's sun.
    vi.setSystemTime(new Date(2027, 3, 10, 7, 0))
    act(() => renderer.update(<Probe minutes={14 * 60} onRender={onRender} />))
    expect(seen[2]).toBe(new Date(2027, 3, 10, 14, 0).getTime())

    act(() => renderer.update(<Probe minutes={9 * 60} onRender={onRender} />))
    expect(seen[3]).toBe(new Date(2027, 3, 10, 9, 0).getTime())
    act(() => renderer.unmount())
  })
})
