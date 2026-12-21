import { describe, expect, it } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import { addCase, emptyReviewFile, type ReviewFile } from '../reviewFile'
import {
  reviewFileAtom,
  reviewSaveAtom,
  reviewStart,
  reviewStoreAtom,
  SAVE_FAILED_TEXT,
  saveErrorAtom,
  savingAtom,
  selectedCaseAtom,
  STORAGE_BROKEN_TEXT,
  type ReviewStore,
} from './review'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function recordingStore(fail = false) {
  const kept: ReviewFile[] = []
  const store: ReviewStore = {
    keep: async (file) => {
      if (fail) throw Error('quota')
      kept.push(file)
    },
  }
  return { kept, store }
}

describe('the legal review’s file atoms', () => {
  it('start from the page’s props: the first case chosen, nothing kept while the stored review is broken', () => {
    const file = addCase(emptyReviewFile(), 'block').file
    const registry = testRegistry({ initialValues: reviewStart(file, ['a note'], true) })
    expect(registry.get(reviewFileAtom)).toBe(file)
    expect(registry.get(selectedCaseAtom)).toBe(file.cases[0].id)
    expect(registry.get(savingAtom)).toBe(false)
  })

  it('keeps the file once it has stood still, and only the last of a run of edits', async () => {
    const { kept, store } = recordingStore()
    const registry = testRegistry({ initialValues: [[reviewStoreAtom, store]] })
    const release = registry.mount(saveErrorAtom)
    const first = addCase(emptyReviewFile(), 'block').file
    const second = addCase(first, 'crossing').file
    registry.set(reviewFileAtom, first)
    await wait(50)
    registry.set(reviewFileAtom, second)
    const result = await settled(registry, reviewSaveAtom)
    expect(result).toMatchObject({ _tag: 'Success', value: 'kept' })
    expect(kept).toEqual([second])
    expect(registry.get(saveErrorAtom)).toBe('')
    release()
  })

  it('says when the browser did not keep the review, and keeps saying it until a write succeeds', async () => {
    let fail = true
    const kept: ReviewFile[] = []
    const store: ReviewStore = {
      keep: async (file) => {
        if (fail) throw Error('quota')
        kept.push(file)
      },
    }
    const registry = testRegistry({ initialValues: [[reviewStoreAtom, store]] })
    const release = registry.mount(saveErrorAtom)
    await settled(registry, reviewSaveAtom)
    expect(registry.get(saveErrorAtom)).toBe(SAVE_FAILED_TEXT)
    fail = false
    registry.set(reviewFileAtom, addCase(emptyReviewFile(), 'block').file)
    // While the next write waits, the failure is still shown.
    expect(registry.get(saveErrorAtom)).toBe(SAVE_FAILED_TEXT)
    await settled(registry, reviewSaveAtom)
    expect(registry.get(saveErrorAtom)).toBe('')
    expect(kept).toHaveLength(1)
    release()
  })

  it('writes nothing while the stored review is broken, and starts when a review is opened or started', async () => {
    const { kept, store } = recordingStore()
    const registry = testRegistry({
      initialValues: [...reviewStart(emptyReviewFile(), [], true), [reviewStoreAtom, store]],
    })
    const release = registry.mount(saveErrorAtom)
    expect(registry.get(saveErrorAtom)).toBe(STORAGE_BROKEN_TEXT)
    await wait(450)
    expect(kept).toEqual([])
    const opened = addCase(emptyReviewFile(), 'block').file
    registry.set(reviewFileAtom, opened)
    registry.set(savingAtom, true)
    expect(registry.get(saveErrorAtom)).toBe(STORAGE_BROKEN_TEXT)
    await settled(registry, reviewSaveAtom)
    expect(kept).toEqual([opened])
    expect(registry.get(saveErrorAtom)).toBe('')
    release()
  })

  it('drops a pending write when the page goes', async () => {
    const { kept, store } = recordingStore()
    const registry = testRegistry({ initialValues: [[reviewStoreAtom, store]] })
    const release = registry.mount(saveErrorAtom)
    registry.set(reviewFileAtom, addCase(emptyReviewFile(), 'block').file)
    registry.dispose()
    release()
    await wait(450)
    expect(kept).toEqual([])
  })
})
