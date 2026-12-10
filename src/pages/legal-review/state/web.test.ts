import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AtomRegistry } from 'effect/reactivity'
import { CASE_FALLBACK } from '../colors'

/** A root element whose status tokens a test sets, and the one observer watching it. */
function stubDocument() {
  const tokens: Record<string, string> = { '--warning': '26 90.5% 37.1%' }
  const observers: { notify: () => void; connected: boolean }[] = []
  vi.stubGlobal('document', { documentElement: {} })
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => tokens[name] ?? '' }))
  vi.stubGlobal(
    'MutationObserver',
    class {
      entry: { notify: () => void; connected: boolean }
      constructor(callback: () => void) {
        this.entry = { notify: callback, connected: false }
        observers.push(this.entry)
      }
      observe() {
        this.entry.connected = true
      }
      disconnect() {
        this.entry.connected = false
      }
    },
  )
  return { tokens, observers }
}

describe('the case colours atom', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())

  it('reads the tokens, follows a theme change, ignores a change that alters no colour and stops when unread', async () => {
    const { tokens, observers } = stubDocument()
    const { caseColoursAtom } = await import('./web')
    const registry = AtomRegistry.make()
    const seen: string[] = []
    const stop = registry.subscribe(caseColoursAtom, (c) => seen.push(c.raised))
    expect(registry.get(caseColoursAtom).raised).toBe('hsl(26, 90.5%, 37.1%)')
    expect(registry.get(caseColoursAtom).open).toBe(CASE_FALLBACK.open)
    expect(observers.filter((o) => o.connected)).toHaveLength(1)

    observers[0].notify()
    expect(seen).toEqual([])
    tokens['--warning'] = '30 80% 50%'
    observers[0].notify()
    expect(seen).toEqual(['hsl(30, 80%, 50%)'])
    expect(registry.get(caseColoursAtom).raised).toBe('hsl(30, 80%, 50%)')

    stop()
    registry.dispose()
    expect(observers.filter((o) => o.connected)).toHaveLength(0)
  })
})
