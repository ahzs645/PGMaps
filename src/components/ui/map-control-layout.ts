import { createContext, useLayoutEffect, useState } from 'react'

export const MapControlLayout = createContext(false)

// A persistent map can have several stacks. Count the visible map once, and
// keep detached workspaces in their own document's coordinate space.
function observeMaps(doc: Document) {
  const listeners = new Map<Element, Set<(comparing: boolean) => void>>()
  const visible = new Set<Element>()
  const update = () => {
    const full = doc.fullscreenElement
    const count = full ? [...visible].filter((el) => full.contains(el)).length : visible.size
    for (const callbacks of listeners.values()) {
      for (const notify of callbacks) notify(count > 1)
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!listeners.has(entry.target)) continue
        // Merely touching the viewport edge also counts as intersecting at threshold zero.
        if (entry.isIntersecting && entry.intersectionRatio >= 0.001) visible.add(entry.target)
        else visible.delete(entry.target)
      }
      update()
    },
    { threshold: 0.001 },
  )
  doc.addEventListener('fullscreenchange', update)
  return (el: Element, notify: (comparing: boolean) => void) => {
    let callbacks = listeners.get(el)
    if (!callbacks) {
      callbacks = new Set()
      listeners.set(el, callbacks)
      observer.observe(el)
    }
    callbacks.add(notify)
    update()
    return () => {
      callbacks.delete(notify)
      if (callbacks.size) return
      observer.unobserve(el)
      listeners.delete(el)
      visible.delete(el)
      if (listeners.size) update()
      else {
        observer.disconnect()
        doc.removeEventListener('fullscreenchange', update)
        documents.delete(doc)
      }
    }
  }
}

const documents = new WeakMap<Document, ReturnType<typeof observeMaps>>()

export function useComparisonLayout(container: HTMLElement | null) {
  const [comparing, setComparing] = useState(false)
  useLayoutEffect(() => {
    if (!container || typeof IntersectionObserver === 'undefined') return
    const doc = container.ownerDocument
    let register = documents.get(doc)
    if (!register) {
      register = observeMaps(doc)
      documents.set(doc, register)
    }
    return register(container, setComparing)
  }, [container])
  return comparing
}
