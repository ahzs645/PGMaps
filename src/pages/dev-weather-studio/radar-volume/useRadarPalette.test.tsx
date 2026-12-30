import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { RadarSource } from './RadarSource'
import { radarReplay } from './replay'
import { useRadarPalette, type RadarPalette } from './useRadarPalette'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

function Panel({ velocity = false, minimum = 5 }) {
  const palette = useRadarPalette(minimum)
  return <RadarSource palette={palette} velocity={velocity} selection={radarReplay} onSelect={vi.fn()} />
}

it('keeps the active palette on failed reads and ignores a pending read after reset', async () => {
  let view!: ReactTestRenderer
  const current = () => view.root.findByType(RadarSource).props.palette as RadarPalette
  const input = { 'aria-label': 'Reflectivity palette (.pal)' }
  const select = (file: File) => {
    const target = { files: [file], value: file.name }
    view.root.findByProps(input).props.onChange({ target })
    expect(target.value).toBe('')
  }
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  try {
    act(() => {
      view = create(<Panel />)
    })
    await act(async () => select(new File(['Color: 0 60 75 90'], 'Local.pal')))
    const table = current().table
    expect(table?.name).toBe('Local.pal')
    expect(current().legend.label).toContain('Local')
    await act(async () => select(new File(['Color: 0 300'], 'Malformed.pal')))
    expect(current().error).toMatch(/Line 1/)
    expect(current().table).toBe(table)
    act(() => view.update(<Panel velocity />))
    expect(view.root.findAllByProps(input)).toHaveLength(0)
    act(() => view.update(<Panel minimum={45} />))
    expect(current().table).toBe(table)
    expect(current().legend.stops[0].value).toBe(45)

    let finish!: (text: string) => void
    const file = new File([], 'Slow.pal')
    vi.spyOn(file, 'text').mockReturnValue(
      new Promise<string>((resolve) => {
        finish = resolve
      }),
    )
    await act(async () => {
      select(file)
      view.root
        .findAllByType('button')
        .find((button) => button.children.includes('Reset palette'))!
        .props.onClick()
      finish('Color: 0 5 10 15')
    })
    expect(current().table).toBeNull()
    expect(current().error).toBe('')
    expect(current().legend.label).toBe('Column maximum')
  } finally {
    act(() => view?.unmount())
    vi.unstubAllGlobals()
  }
})

it('loads a WxTools palette only on click, credits it and cancels obsolete downloads', async () => {
  let view!: ReactTestRenderer
  const current = () => view.root.findByType(RadarSource).props.palette as RadarPalette
  const choose = (value: string) =>
    view.root.findByProps({ label: 'WxTools palette' }).props.onChange({ target: { value } })
  const click = (name: string) =>
    view.root
      .findAllByType('button')
      .find((b) => b.children.includes(name))!
      .props.onClick()
  const get = vi.fn()
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('fetch', get)
  try {
    act(() => {
      view = create(<Panel />)
    })
    const credit = view.root.findByProps({ href: 'https://www.wxtools.org/reflectivity/bens-br' })
    expect(JSON.stringify(credit.props.children)).toContain('Ben Mitchell')
    act(() => choose('awips'))
    expect(get).not.toHaveBeenCalled()
    get.mockResolvedValueOnce(new Response('SolidColor: 0 8 15 24'))
    await act(async () => click('Load palette'))
    expect(get.mock.calls[0][0]).toBe('https://www.wxtools.org/files/reflectivity/AWIPS.pal')
    expect(current().legend.label).toContain('AWIPS')
    act(() => choose('dark-z'))
    get.mockRejectedValueOnce(new TypeError('Network error'))
    await act(async () => click('Load palette'))
    expect(current().error).toContain('Cannot reach WxTools')
    expect(current().table?.source?.id).toBe('awips')
    expect(view.root.findAllByProps({ href: 'https://www.wxtools.org/reflectivity/awips' }).length).toBeGreaterThan(0)
    let finish!: (value: Response) => void
    get.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
    )
    act(() => click('Load palette'))
    const signal = get.mock.calls[2][1].signal
    expect(signal.aborted).toBe(false)
    expect(current().loading).toBe(true)
    await act(async () => {
      await current().load(new File(['Color: 0 90 80 70'], 'Replacement.pal'))
      finish(new Response('Color: 0 200 90 80'))
    })
    expect(signal.aborted).toBe(true)
    expect(current().table?.name).toBe('Replacement.pal')
    expect(current().loading).toBe(false)
    expect(current().error).toBe('')
  } finally {
    act(() => view?.unmount())
    vi.unstubAllGlobals()
  }
})
