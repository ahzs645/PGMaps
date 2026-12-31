import { AsyncResult } from 'effect/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import type { CrownFeature, TreeCrop, TreeIsolation } from '../treeIsolation'
import {
  COMPARISON_RETURN_BUDGET,
  pinnedCropsAtom,
  pinRestoreAtom,
  treeCropReadAtom,
  type IsolateTreeReturns,
} from './trees'

const disposers: (() => void)[] = []
afterEach(() => disposers.splice(0).forEach((d) => d()))

const crown = (id: string) => ({ properties: { id } }) as unknown as CrownFeature
const data = { crowns: { features: ['a', 'b', 'c'].map(crown) } } as unknown as TreeIsolation
const cropOf = (id: string, points: number) => ({ id, points: new Array(points).fill(null) }) as unknown as TreeCrop

/** An isolate that records each crown asked for and its signal; `points` per crop, or never answering. */
function recordingIsolate(points?: number) {
  const asked: { id: string; signal: AbortSignal }[] = []
  const isolate: IsolateTreeReturns = (_data, c, _base, _cloud, signal, onProgress) => {
    asked.push({ id: c.properties.id, signal })
    onProgress('Reading nodes')
    if (points === undefined) return new Promise(() => {})
    return Promise.resolve(cropOf(c.properties.id, points))
  }
  return { asked, isolate }
}

function registry() {
  const r = testRegistry()
  disposers.push(() => r.dispose())
  return r
}

describe('the tree inspector’s reads', () => {
  it('crops a crown, reporting progress then the returns read', async () => {
    const r = registry()
    const { isolate } = recordingIsolate(3)
    const atom = treeCropReadAtom({ data, crown: crown('a'), base: '', cloudUrl: '', attempt: 0, isolate })
    const seen: string[] = []
    disposers.push(r.subscribe(atom, (v) => AsyncResult.isSuccess(v) && seen.push(v.value.status), { immediate: true }))
    const result = await settled(r, atom)
    expect(AsyncResult.isSuccess(result) && result.value.crop?.points).toHaveLength(3)
    expect(seen[0]).toBe('Reading nodes')
    expect(seen.at(-1)).toBe('3 cropped original returns')
  })

  it('restores pins from kept crops first and reads only the rest', async () => {
    const r = registry()
    r.set(pinnedCropsAtom('review'), new Map([['a', cropOf('a', 2)]]))
    const { asked, isolate } = recordingIsolate(2)
    const atom = pinRestoreAtom({ data, key: 'review', pins: ['a', 'b'], base: '', cloudUrl: '', isolate })
    const result = await settled(r, atom)
    expect(asked.map((a) => a.id)).toEqual(['b'])
    expect(AsyncResult.isSuccess(result) && result.value).toBe(
      'Review and comparison IDs saved. Source points fetched only when needed.',
    )
    expect([...r.get(pinnedCropsAtom('review')).keys()]).toEqual(['a', 'b'])
  })

  it('stops restoring at the return budget', async () => {
    const r = registry()
    const { isolate } = recordingIsolate(COMPARISON_RETURN_BUDGET / 2 + 1)
    const result = await settled(
      r,
      pinRestoreAtom({ data, key: 'budget', pins: ['a', 'b', 'c'], base: '', cloudUrl: '', isolate }),
    )
    expect(AsyncResult.isSuccess(result) && result.value).toBe(
      'Comparison return budget reached. Remove a pin to restore another.',
    )
    expect([...r.get(pinnedCropsAtom('budget')).keys()]).toEqual(['a'])
  })

  it('aborts a restore nobody shows any more', async () => {
    const r = registry()
    const { asked, isolate } = recordingIsolate()
    const release = r.mount(pinRestoreAtom({ data, key: 'gone', pins: ['a'], base: '', cloudUrl: '', isolate }))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(asked).toHaveLength(1)
    release()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(asked[0].signal.aborted).toBe(true)
  })
})
