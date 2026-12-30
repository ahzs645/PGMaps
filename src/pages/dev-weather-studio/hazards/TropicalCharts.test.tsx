import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DialogShell } from '@/components/ui/dialog-shell'
import { TropicalCharts } from './TropicalCharts'

vi.mock('@/components/ui/dialog-shell', () => ({ DialogShell: ({ children }: { children: ReactNode }) => children }))

let view: ReactTestRenderer
function mount() {
  vi.useFakeTimers()
  act(() => {
    view = create(<TropicalCharts />)
  })
  return view.root
}
function press(label: string) {
  const button = view.root
    .findAllByType('button')
    .find((item) => item.children.some((child) => typeof child === 'string' && child.trim() === label))
  expect(button, label).toBeDefined()
  act(() => button!.props.onClick({ currentTarget: { closest: () => null } }))
}
afterEach(() => {
  act(() => view?.unmount())
  vi.useRealTimers()
})

describe('NHC tropical surface forecast charts', () => {
  it('opens one image on demand, keeps validity on the original chart and zooms without reloading', () => {
    const root = mount()
    expect(root.findAllByType('img')).toEqual([])
    press('NHC marine charts')
    const chart = root.findByType('img')
    expect(chart.props.src).toBe('https://tgftp.nws.noaa.gov/fax/PYFE80.gif')
    expect(chart.props.crossOrigin).toBeUndefined()
    expect(root.findByType(DialogShell).props.subtitle).toContain('ISSUED and VALID')
    expect(root.findAllByType('time')).toEqual([])
    expect(root.findAllByType('a').map((item) => item.props.href)).toContain(chart.props.src)
    expect(chart.props.hidden).toBe(true)
    act(() => chart.props.onLoad())
    expect(chart.props.hidden).toBe(false)
    press('Actual size')
    expect(root.findByProps({ role: 'region' }).props.tabIndex).toBe(0)
    press('Fit chart')
    expect(root.findByType('img')).toBe(chart)
    expect(vi.getTimerCount()).toBe(0)
    press('+48 h')
    act(() => root.findByType(DialogShell).props.onClose())
    expect(root.findAllByType('img')).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['East Pacific', '12 UTC', 'PYFE80', 'PYFI82', 'PYFK84'],
    ['East Pacific', '00 UTC', 'PYFE79', 'PYFI81', 'PYFK83'],
    ['Atlantic', '12 UTC', 'PYEE80', 'PYEI82', 'PYEK84'],
    ['Atlantic', '00 UTC', 'PYEE79', 'PYEI81', 'PYEK83'],
  ])('uses the NWS products for %s valid at %s and ignores stale events', (basin, hour, first, second, third) => {
    const root = mount()
    press('NHC marine charts')
    press(basin)
    press(hour)
    const old = root.findByType('img')
    const staleError = old.props.onError
    expect(old.props.src).toBe(`https://tgftp.nws.noaa.gov/fax/${first}.gif`)
    press('+48 h')
    act(() => staleError())
    const current = root.findByType('img')
    expect(current.props.src).toBe(`https://tgftp.nws.noaa.gov/fax/${second}.gif`)
    act(() => current.props.onLoad())
    press('+72 h')
    expect(root.findByType('img').props.src).toBe(`https://tgftp.nws.noaa.gov/fax/${third}.gif`)
    expect(root.findByType('img').props.hidden).toBe(true)
  })

  it.each(['error', 'timeout'])('waits for manual retry after an image %s', (reason) => {
    const root = mount()
    press('NHC marine charts')
    press('Atlantic')
    act(() => {
      if (reason === 'error') root.findByType('img').props.onError()
      else vi.advanceTimersByTime(20_000)
    })
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(root.findByProps({ role: 'alert' })).toBeDefined()
    expect(root.findAllByType('img')).toEqual([])
    expect(root.findAllByType('a').map((item) => item.props.href)).toContain('https://www.weather.gov/marine/gulf')
    press('Try again')
    expect(root.findByType('img').props.src).toBe('https://tgftp.nws.noaa.gov/fax/PYEE80.gif')
  })
})
