import { describe, expect, it } from 'vitest'
import { RecentCache } from './recentCache'

describe('RecentCache', () => {
  it('lets go of the entry used longest ago, never the one just used', () => {
    const cache = new RecentCache<string, number>(2)
    cache.set('a', 1).set('b', 2)
    expect(cache.get('a')).toBe(1)
    cache.set('c', 3)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(1)
    expect(cache.get('c')).toBe(3)
    expect(cache.size).toBe(2)
  })

  it('keeps the same object for a key while it stays', () => {
    const cache = new RecentCache<string, object>(1)
    const value = {}
    cache.set('k', value)
    expect(cache.get('k')).toBe(value)
    expect(() => new RecentCache(0)).toThrow()
  })
})
