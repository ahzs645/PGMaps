// @vitest-environment node
import { RegistryContext } from '@effect/atom-react'
import type { AtomRegistry } from 'effect/reactivity'
import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { cableLayoutClientAtom, type CableLayoutClient } from '../state/cableLayout'
import type { CableLayoutInput, CableLayoutResult, LayoutToAnalyse } from './cableLayout'
import {
  clearEditCheck,
  clearLayoutFocus,
  drawnEditResult,
  focusLayoutRow,
  getEditCheck,
  getLayoutFocus,
  scheduleEditCheck,
  setEditCheckError,
  useClearStaleSpanFocus,
} from './editStore'
import { EDIT_CHECK_DELAY_MS } from './layoutEdit'

const analyze = vi.fn<CableLayoutClient['analyze']>()
let registry: AtomRegistry.AtomRegistry
const read = (cableId: string) => getEditCheck(registry, cableId)

const input = {} as CableLayoutInput
const layout = (h: number): LayoutToAnalyse => ({
  preTensionKN: 90,
  complete: true,
  supports: [
    { stationM: 0, heightM: 12 },
    { stationM: 150, heightM: h },
    { stationM: 300, heightM: 8 },
  ],
})
const resultFor = (h: number) => ({ objective: h }) as unknown as CableLayoutResult

beforeEach(() => {
  vi.useFakeTimers()
  analyze.mockReset()
  const client: CableLayoutClient = { search: () => Promise.reject(Error('No search here.')), analyze }
  registry = testRegistry({ initialValues: [[cableLayoutClientAtom, client]] })
})
afterEach(() => {
  clearEditCheck(registry, 'd1')
  clearLayoutFocus(registry)
  registry.dispose()
  vi.useRealTimers()
})

describe('edited layout check', () => {
  it('waits for the edits to settle and checks only the latest', async () => {
    analyze.mockImplementation(async (_input, l) => resultFor(l.supports[1].heightM))
    scheduleEditCheck(registry, 'd1', 'line', 'a', input, layout(10))
    vi.advanceTimersByTime(EDIT_CHECK_DELAY_MS - 50)
    scheduleEditCheck(registry, 'd1', 'line', 'b', input, layout(12))
    expect(read('d1')).toMatchObject({ status: 'pending', checkKey: 'b' })
    vi.advanceTimersByTime(EDIT_CHECK_DELAY_MS - 1)
    expect(analyze).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(analyze).toHaveBeenCalledTimes(1)
    expect(analyze.mock.calls[0][1].supports[1].heightM).toBe(12)
    await vi.runAllTimersAsync()
    expect(read('d1')).toMatchObject({ status: 'done', checkKey: 'b', result: resultFor(12) })
    // The same edit again is already checked.
    scheduleEditCheck(registry, 'd1', 'line', 'b', input, layout(12))
    expect(read('d1')?.status).toBe('done')
    expect(analyze).toHaveBeenCalledTimes(1)
  })

  it('cancels a check still running when the layout changes, and keeps the last rope drawn', async () => {
    const signals: AbortSignal[] = []
    analyze.mockImplementationOnce(async (_i, l) => resultFor(l.supports[1].heightM))
    analyze.mockImplementationOnce(
      (_i, _l, options) =>
        new Promise((_resolve, reject) => {
          signals.push(options!.signal!)
          options!.signal!.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError')))
        }),
    )
    analyze.mockImplementationOnce(async (_i, l) => resultFor(l.supports[1].heightM))
    scheduleEditCheck(registry, 'd1', 'line', 'a', input, layout(10))
    await vi.advanceTimersByTimeAsync(EDIT_CHECK_DELAY_MS)
    expect(read('d1')?.status).toBe('done')
    scheduleEditCheck(registry, 'd1', 'line', 'b', input, layout(14))
    await vi.advanceTimersByTimeAsync(EDIT_CHECK_DELAY_MS)
    expect(read('d1')?.status).toBe('running')
    // While b runs, the chart keeps drawing a's rope, marked as pending.
    expect(drawnEditResult(read('d1'), 'line', 'b')).toEqual({ result: resultFor(10), pending: true })
    scheduleEditCheck(registry, 'd1', 'line', 'c', input, layout(16))
    expect(signals[0].aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(EDIT_CHECK_DELAY_MS)
    expect(read('d1')).toMatchObject({ status: 'done', checkKey: 'c', result: resultFor(16) })
    expect(drawnEditResult(read('d1'), 'line', 'c')).toEqual({ result: resultFor(16), pending: false })
    // A result for another D-line state is never drawn.
    expect(drawnEditResult(read('d1'), 'moved line', 'c')).toBeNull()
  })

  it('records why an edit cannot be checked without sending it', () => {
    setEditCheckError(registry, 'd1', 'line', 'a', 'Ground is unknown under the support at 150 m.')
    expect(read('d1')).toMatchObject({ status: 'error', error: expect.stringMatching(/unknown/) })
    vi.advanceTimersByTime(EDIT_CHECK_DELAY_MS * 2)
    expect(analyze).not.toHaveBeenCalled()
    clearEditCheck(registry, 'd1')
    expect(read('d1')).toBeUndefined()
  })

  it('toggles the located row', () => {
    focusLayoutRow(registry, 'd1', 'clearance', 120)
    expect(getLayoutFocus(registry)).toMatchObject({ cableId: 'd1', rowId: 'clearance', x: 120 })
    focusLayoutRow(registry, 'd1', 'span:0', 40)
    expect(getLayoutFocus(registry)).toMatchObject({ rowId: 'span:0', x: 40 })
    focusLayoutRow(registry, 'd1', 'span:0', 40)
    expect(getLayoutFocus(registry)).toBeNull()
  })

  it('clears a pressed span row once the spans change, and keeps other rows', () => {
    const Spans = ({ spans }: { spans: { fromM: number; toM: number }[] }) => {
      useClearStaleSpanFocus('d1', spans)
      return null
    }
    const before = [
      { fromM: 0, toM: 190 },
      { fromM: 190, toM: 380 },
    ]
    // The hook reads the designer's registry, as under the page's `ToolState`.
    const spansIn = (spans: { fromM: number; toM: number }[]) =>
      createElement(RegistryContext.Provider, { value: registry }, createElement(Spans, { spans }))
    let renderer!: ReturnType<typeof create>
    act(() => {
      renderer = create(spansIn(before))
    })
    focusLayoutRow(registry, 'd1', 'span:1', 300)
    // The same spans again (a re-render, or a re-check that moved nothing) keep the row pressed.
    act(() => renderer.update(spansIn(before.map((s) => ({ ...s })))))
    expect(getLayoutFocus(registry)).toMatchObject({ rowId: 'span:1' })
    act(() =>
      renderer.update(
        spansIn([
          { fromM: 0, toM: 300 },
          { fromM: 300, toM: 380 },
        ]),
      ),
    )
    expect(getLayoutFocus(registry)).toBeNull()
    focusLayoutRow(registry, 'd1', 'clearance', 120)
    act(() => renderer.update(spansIn(before)))
    expect(getLayoutFocus(registry)).toMatchObject({ rowId: 'clearance' })
    act(() => renderer.unmount())
  })
})
