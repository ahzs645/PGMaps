import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import type { RawMonitor } from '../monitorRows'
import { keptMonitorsAtom, monitorReadAtom, monitorReaderAtom, type MonitorReader } from './monitors'

const rows: RawMonitor[] = [
  { id: 2, name: 'Zed', network: 'PurpleAir', latitude: 53.9, longitude: -122.7, pm25_1hr: 4 },
  { id: 1, name: 'Alpha', network: 'agency', latitude: '54.1', longitude: '-122.8' },
  { id: 3, name: 'No place', network: 'agency' },
]

const reader = (rows: (aqmap: boolean, signal: AbortSignal) => Promise<RawMonitor[]>): MonitorReader => ({ rows })

describe('the monitor read atom', () => {
  it('turns the reader’s rows into monitors sorted by name, dropping rows with no place', async () => {
    const asked: boolean[] = []
    const registry = testRegistry({
      initialValues: [[monitorReaderAtom, reader(async (aqmap) => (asked.push(aqmap), rows))]],
    })
    const monitors = await settledValue(registry, monitorReadAtom(false))
    expect(asked).toEqual([false])
    expect(monitors.map((m) => [m.name, m.network])).toEqual([
      ['Alpha', 'FEM'],
      ['Zed', 'PA'],
    ])
    expect(monitors[0].pm25OneHour).toBeNull()
    expect(registry.get(keptMonitorsAtom(false))).toBe(monitors)
  })

  it('fills the aq map’s missing observations with simulated ones, and keeps the two variants apart', async () => {
    const registry = testRegistry({ initialValues: [[monitorReaderAtom, reader(async () => rows)]] })
    const aqmap = await settledValue(registry, monitorReadAtom(true))
    expect(aqmap.every((m) => m.pm25OneHour !== null)).toBe(true)
    expect(aqmap[0].metadata?.simulated).toBe('true')
    expect(registry.get(keptMonitorsAtom(false))).toEqual([])
  })

  it('fails with the reader’s message, or the old wording when it has none', async () => {
    const registry = testRegistry({
      initialValues: [[monitorReaderAtom, reader(async () => Promise.reject(Error('')))]],
    })
    const result = await settled(registry, monitorReadAtom(false))
    expect(result._tag).toBe('Failure')
    if (result._tag === 'Failure') expect(String(result.cause)).toContain('Unable to load monitor data')
  })

  it('refuses without a reader rather than reaching a network', async () => {
    const result = await settled(testRegistry(), monitorReadAtom(false))
    expect(result._tag).toBe('Failure')
  })

  it('aborts a read still going when the registry goes', async () => {
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      initialValues: [
        [
          monitorReaderAtom,
          reader(
            (_aqmap, signal) =>
              new Promise((_resolve, reject) => {
                signals.push(signal)
                signal.addEventListener('abort', () => reject(signal.reason))
              }),
          ),
        ],
      ],
    })
    registry.mount(monitorReadAtom(false))
    await new Promise((r) => setTimeout(r, 1))
    registry.dispose()
    expect(signals.map((s) => s.aborted)).toEqual([true])
  })
})
