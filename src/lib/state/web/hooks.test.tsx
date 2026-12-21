import { useAtomValue } from '@effect/atom-react'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { useLayoutEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it } from 'vitest'
import { answeredSince, numberedReads, type NumberedRead } from '../numberedReads'
import { useJoinedRead, useRead } from './hooks'
import { ToolState } from './ToolState'

const trees: ReactTestRenderer[] = []
afterEach(() => act(() => trees.splice(0).forEach((tree) => tree.unmount())))
const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}

it('useRead gives the last value, the failure and a retry that reads again', async () => {
  let calls = 0
  const read = Atom.make(() =>
    Effect.suspend(() => (++calls === 2 ? Effect.fail(Error('Not now')) : Effect.succeed(calls))),
  )
  const shown: ReturnType<typeof useRead<number, Error>>[] = []
  function Reader() {
    const value = useRead(read)
    useLayoutEffect(() => void shown.push(value))
    return null
  }
  await act(async () => {
    trees.push(
      create(
        <ToolState>
          <Reader />
        </ToolState>,
      ),
    )
    await settle()
  })
  expect(shown.at(-1)).toMatchObject({ data: 1, loading: false, error: '' })
  await act(async () => {
    shown.at(-1)!.retry()
    await settle()
  })
  expect(shown.at(-1)).toMatchObject({ data: 1, loading: false, error: 'Not now' })
  await act(async () => {
    shown.at(-1)!.retry()
    await settle()
  })
  expect(shown.at(-1)).toMatchObject({ data: 3, loading: false, error: '', failure: undefined })
})

it('useJoinedRead asks one fresh read for a panel that joins, and shows it no earlier answer', async () => {
  const answers: ((value: string) => void)[] = []
  type State = NumberedRead & { answer?: string; peek: () => void }
  const status = Atom.make((get): State => {
    const reads = numberedReads()
    let current: State
    const read = () => {
      const { number, signal } = reads.next()
      current = { ...current, asked: number }
      answers.push((answer) => {
        if (signal.aborted) return
        current = { ...current, answer, answerOf: number }
        get.setSelf(current)
      })
    }
    current = { asked: 0, answerOf: 0, peek: read }
    get.addFinalizer(reads.stop)
    read()
    return current
  })
  const shown: Record<string, string | undefined> = {}
  function Panel({ name }: { name: string }) {
    const first = useJoinedRead(status, { asked: (s) => s.asked, peek: (s) => s.peek() })
    const state = useAtomValue(status)
    useLayoutEffect(() => {
      shown[name] = answeredSince(state, first) ? state.answer : undefined
    })
    return null
  }
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ToolState>
        <Panel name="a" />
      </ToolState>,
    )
    await settle()
  })
  trees.push(tree!)
  await act(async () => answers[0]('first'))
  expect(shown.a).toBe('first')
  await act(async () => {
    tree!.update(
      <ToolState>
        <Panel name="a" />
        <Panel name="b" />
      </ToolState>,
    )
    await settle()
  })
  // The joining panel asked read 2 and shows nothing until it answers; the first keeps its answer.
  expect(answers).toHaveLength(2)
  expect(shown.a).toBe('first')
  expect(shown.b).toBeUndefined()
  await act(async () => answers[1]('second'))
  expect(shown).toEqual({ a: 'second', b: 'second' })
})
