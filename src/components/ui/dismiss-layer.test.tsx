import { useRef } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasLayerAbove, isOpenLayer, pressIsInside, useDismissLayer } from './dismiss-layer'

/**
 * A small stand-in for the DOM: elements in document order, each with its attributes, a box and its children. The
 * unit suite runs in Node, without a DOM; this is enough for the layer rule, which reads only these.
 */
type Fake = Element & { attrs: Record<string, string>; kids: Fake[]; order: number; box: DOMRect }
function makeDocument() {
  const all: Fake[] = []
  const doc = {
    querySelectorAll: (selector: string) =>
      all.filter((element) => selector === '[data-floating-layer]' && 'data-floating-layer' in element.attrs),
    documentElement: null as unknown as Fake,
    body: null as unknown as Fake,
  }
  const element = (attrs: Record<string, string> = {}, parent?: Fake, box = [0, 0, 0, 0]): Fake => {
    const self = {
      attrs,
      kids: [] as Fake[],
      order: all.length,
      nodeType: 1,
      isConnected: true,
      ownerDocument: doc,
      box: { left: box[0], top: box[1], right: box[2], bottom: box[3], width: box[2] - box[0] } as DOMRect,
      getBoundingClientRect: () => self.box,
      getAttribute: (name: string) => attrs[name] ?? null,
      hasAttribute: (name: string) => name in attrs,
      contains: (other: Fake): boolean => other === (self as unknown) || self.kids.some((kid) => kid.contains(other)),
      compareDocumentPosition: (other: Fake) => (other.order > self.order ? 4 : 2),
      closest: (selector: string): Fake | null => {
        if (selector === '[data-floating-layer]') {
          for (const candidate of all)
            if ('data-floating-layer' in candidate.attrs && candidate.contains(self as never)) return candidate
        }
        return null
      },
    } as unknown as Fake
    all.push(self)
    parent?.kids.push(self)
    return self
  }
  doc.documentElement = element()
  doc.body = element({}, doc.documentElement)
  return { doc, element }
}

describe('the floating layer rule', () => {
  it('counts a later open layer, or one inside, as above; a closing or earlier one is not', () => {
    const { doc, element } = makeDocument()
    const earlier = element({ 'data-floating-layer': '' }, doc.body)
    const panel = element({ 'data-floating-layer': '' }, doc.body)
    expect(hasLayerAbove(panel)).toBe(false)
    expect(hasLayerAbove(earlier)).toBe(true)
    // A dropdown's list opened from the panel, in its own portal after it.
    const list = element({ 'data-floating-layer': '', 'data-state': 'open' }, doc.body)
    expect(hasLayerAbove(panel)).toBe(true)
    list.attrs['data-state'] = 'closed'
    expect(isOpenLayer(list)).toBe(false)
    expect(hasLayerAbove(panel)).toBe(false)
    // A popover still animating closed is hidden from input.
    list.attrs['data-state'] = 'open'
    list.attrs['aria-hidden'] = 'true'
    expect(hasLayerAbove(panel)).toBe(false)
  })

  it('reads a press on <html> by its point, as when a modal list turns the body’s pointer events off', () => {
    const { doc, element } = makeDocument()
    const panel = element({ 'data-floating-layer': '' }, doc.body, [100, 100, 300, 400])
    const control = element({}, panel)
    expect(pressIsInside({ target: control, clientX: 0, clientY: 0 }, [panel])).toBe(true)
    expect(pressIsInside({ target: doc.documentElement, clientX: 150, clientY: 200 }, [panel])).toBe(true)
    expect(pressIsInside({ target: doc.documentElement, clientX: 50, clientY: 200 }, [panel])).toBe(false)
    const elsewhere = element({}, doc.body)
    expect(pressIsInside({ target: elsewhere, clientX: 150, clientY: 200 }, [panel])).toBe(false)
    // A press in any floating layer (a portalled list) is never outside.
    const list = element({ 'data-floating-layer': '' }, doc.body)
    expect(pressIsInside({ target: element({}, list), clientX: 0, clientY: 0 }, [panel])).toBe(true)
  })
})

describe('useDismissLayer', () => {
  let view = new EventTarget()
  let mounted: ReactTestRenderer | null = null
  beforeEach(() => {
    view = new EventTarget()
    vi.stubGlobal('window', view)
  })
  afterEach(() => {
    act(() => mounted?.unmount())
    mounted = null
    vi.unstubAllGlobals()
  })

  function mount(panel: Element, onDismiss: (reason: string) => void) {
    function Layer() {
      const ref = useRef<Element | null>(panel)
      useDismissLayer({ open: true, layer: ref, onDismiss })
      return null
    }
    act(() => {
      mounted = create(<Layer />)
    })
  }
  const press = (target: Element, clientX = 0, clientY = 0) => {
    const event = new Event('pointerdown', { bubbles: true, cancelable: true })
    Object.defineProperties(event, {
      target: { value: target },
      clientX: { value: clientX },
      clientY: { value: clientY },
    })
    view.dispatchEvent(event)
  }
  const escape = () => {
    const event = new Event('keydown', { cancelable: true })
    Object.defineProperty(event, 'key', { value: 'Escape' })
    view.dispatchEvent(event)
    return event
  }

  it('closes on a press outside and on Escape', () => {
    const { doc, element } = makeDocument()
    const panel = element({ 'data-floating-layer': '' }, doc.body, [0, 0, 100, 100])
    const onDismiss = vi.fn()
    mount(panel, onDismiss)
    press(element({}, panel))
    expect(onDismiss).not.toHaveBeenCalled()
    press(element({}, doc.body), 500, 500)
    expect(onDismiss).toHaveBeenLastCalledWith('outside')
    expect(escape().defaultPrevented).toBe(true)
    expect(onDismiss).toHaveBeenLastCalledWith('escape')
  })

  it('stays open while a dropdown opened from it is dismissed, by a press in the panel or by Escape', () => {
    const { doc, element } = makeDocument()
    const panel = element({ 'data-floating-layer': '' }, doc.body, [0, 0, 100, 100])
    const onDismiss = vi.fn()
    mount(panel, onDismiss)
    const list = element({ 'data-floating-layer': '', 'data-state': 'open' }, doc.body)
    // The open Radix list has turned the body's pointer events off: the press in the panel lands on <html>.
    press(doc.documentElement, 50, 50)
    // And a press right outside both closes the list only.
    press(element({}, doc.body), 500, 500)
    const key = escape()
    expect(onDismiss).not.toHaveBeenCalled()
    // Left for the list's own handler.
    expect(key.defaultPrevented).toBe(false)
    list.attrs['data-state'] = 'closed'
    escape()
    expect(onDismiss).toHaveBeenCalledWith('escape')
  })
})
