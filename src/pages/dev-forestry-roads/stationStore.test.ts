import { describe, expect, it, vi } from 'vitest'
import { createStationStore } from './stationStore'

describe('createStationStore', () => {
  it('holds the station as set and notifies only on a change', () => {
    const store = createStationStore()
    const listener = vi.fn()
    const stop = store.subscribe(listener)
    expect(store.get()).toBe(0)
    store.set(105.3)
    expect(store.get()).toBe(105.3)
    store.set(105.3)
    expect(listener).toHaveBeenCalledTimes(1)
    store.set((previous) => previous + 20)
    expect(store.get()).toBeCloseTo(125.3, 9)
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    store.set(0)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('lets a listener unsubscribe another while it is being notified', () => {
    const store = createStationStore(10)
    const second = vi.fn()
    let stopSecond = () => {}
    store.subscribe(() => stopSecond())
    stopSecond = store.subscribe(second)
    store.set(20)
    expect(second).toHaveBeenCalledTimes(1)
    store.set(30)
    expect(second).toHaveBeenCalledTimes(1)
  })
})
