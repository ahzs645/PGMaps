import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import {
  bcEnviroScreenReadAtom,
  bcEnviroScreenReaderAtom,
  keptBcEnviroScreenReleaseAtom,
  projectLookupAtom,
  projectSlugAtom,
  projectTitleAtom,
  type BcEnviroScreenRelease,
  type BcEnviroScreenReader,
} from './reads'

const release = (releaseId: string): BcEnviroScreenRelease => ({
  releaseId,
  manifest: {} as BcEnviroScreenRelease['manifest'],
  rowsByLhaCode: new Map(),
})

const reader = (read: BcEnviroScreenReader['read']): BcEnviroScreenReader => ({ read })

describe('the BC EnviroScreen read', () => {
  it('keeps the release it read', async () => {
    const next = release('2026-11')
    const registry = testRegistry({ initialValues: [[bcEnviroScreenReaderAtom, reader(async () => next)]] })
    expect(await settledValue(registry, bcEnviroScreenReadAtom)).toBe(next)
    expect(registry.get(keptBcEnviroScreenReleaseAtom)).toBe(next)
  })

  it('fails with the reader’s message and leaves the last valid release kept', async () => {
    const last = release('2026-10')
    const registry = testRegistry({
      initialValues: [
        [bcEnviroScreenReaderAtom, reader(async () => Promise.reject(Error('Remote: 503 Local: 404')))],
        [keptBcEnviroScreenReleaseAtom, last],
      ],
    })
    const result = await settled(registry, bcEnviroScreenReadAtom)
    expect(result._tag).toBe('Failure')
    if (result._tag === 'Failure') expect(String(result.cause)).toContain('Remote: 503 Local: 404')
    expect(registry.get(keptBcEnviroScreenReleaseAtom)).toBe(last)
  })

  it('refuses without a reader rather than reaching a network', async () => {
    expect((await settled(testRegistry(), bcEnviroScreenReadAtom))._tag).toBe('Failure')
  })

  it('aborts a read still going when its last reader goes, and reads again on the next', async () => {
    const signals: AbortSignal[] = []
    const registry = testRegistry({
      initialValues: [
        [
          bcEnviroScreenReaderAtom,
          reader(
            (signal) =>
              new Promise((_resolve, reject) => {
                signals.push(signal)
                signal.addEventListener('abort', () => reject(signal.reason))
              }),
          ),
        ],
      ],
    })
    const release = registry.mount(bcEnviroScreenReadAtom)
    await new Promise((r) => setTimeout(r, 1))
    release()
    await new Promise((r) => setTimeout(r, 1))
    expect(signals.map((s) => s.aborted)).toEqual([true])
    registry.mount(bcEnviroScreenReadAtom)
    await new Promise((r) => setTimeout(r, 1))
    expect(signals).toHaveLength(2)
    registry.dispose()
    expect(signals[1].aborted).toBe(true)
  })
})

describe('the linked project’s title', () => {
  it('is the package’s title, else the slug, and null with no link', async () => {
    const titles: Record<string, string | null> = { known: 'Healthy parks', unknown: null }
    const lookup = { titleOf: async (slug: string) => titles[slug] ?? null }
    for (const [slug, title] of [
      ['known', 'Healthy parks'],
      ['unknown', 'unknown'],
      [null, null],
    ] as const) {
      const registry = testRegistry({
        initialValues: [
          [projectLookupAtom, lookup],
          [projectSlugAtom, slug],
        ],
      })
      expect(await settledValue(registry, projectTitleAtom)).toBe(title)
    }
  })

  it('stays null when the lookup fails, so no baseline is pinned', async () => {
    const registry = testRegistry({
      initialValues: [
        [projectLookupAtom, { titleOf: () => Promise.reject(Error('offline')) }],
        [projectSlugAtom, 'known'],
      ],
    })
    expect(await settledValue(registry, projectTitleAtom)).toBeNull()
  })
})
