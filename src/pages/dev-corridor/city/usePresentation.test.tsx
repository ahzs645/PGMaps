import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { usePresentation } from './usePresentation'

function Controls() {
  const { menu, controls, active, orbit, spin, toggle } = usePresentation(true)
  return (
    <>
      <button id="menu" ref={menu} onClick={toggle} />
      {active && <button id="motion" ref={controls} onClick={spin} aria-pressed={orbit} />}
    </>
  )
}

it('opens a shared presentation still, restores keyboard focus and requires a fresh opt-in after interruption', () => {
  const media = Object.assign(new EventTarget(), { matches: false })
  const tab = Object.assign(new EventTarget(), { hidden: false, activeElement: null as Control | null })
  class Control {
    isConnected = true
    closest(selector: string) {
      return selector === '.city' ? this : null
    }
    focus() {
      tab.activeElement = this
    }
  }
  const menu = new Control()
  const motion = new Control()
  const opener = new Control()
  vi.stubGlobal('document', tab)
  vi.stubGlobal('window', { matchMedia: () => media })
  vi.stubGlobal('HTMLElement', Control)
  let screen!: ReactTestRenderer
  try {
    act(() => {
      screen = create(<Controls />, {
        createNodeMock: (el) => ((el.props as { id: string }).id === 'menu' ? menu : motion),
      })
    })
    const button = (id: string) => screen.root.findByProps({ id })
    const toggle = () => act(() => button('menu').props.onClick())
    const spin = () => act(() => button('motion').props.onClick())
    const rotating = () => button('motion').props['aria-pressed']
    expect(tab.activeElement).toBe(motion)
    expect(rotating()).toBe(false)
    toggle()
    expect(tab.activeElement).toBe(menu)
    opener.focus()
    toggle()
    expect(tab.activeElement).toBe(motion)
    spin()
    expect(rotating()).toBe(true)
    for (const hidden of [true, false]) {
      tab.hidden = hidden
      act(() => {
        tab.dispatchEvent(new Event('visibilitychange'))
      })
      expect(rotating()).toBe(false)
    }
    spin()
    expect(rotating()).toBe(true)
    for (const matches of [true, false]) {
      media.matches = matches
      act(() => {
        media.dispatchEvent(new Event('change'))
      })
      expect(rotating()).toBe(false)
    }
    toggle()
    expect(tab.activeElement).toBe(opener)
    toggle()
    opener.isConnected = false
    toggle()
    expect(tab.activeElement).toBe(menu)
  } finally {
    act(() => screen?.unmount())
    vi.unstubAllGlobals()
  }
})
