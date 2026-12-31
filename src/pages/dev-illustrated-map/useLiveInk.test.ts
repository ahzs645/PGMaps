import { describe, expect, it } from 'vitest'
import { InkPool, type LiveInkRequest } from './useLiveInk'

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null
  held: number[] = []
  ended = false
  postMessage(message: { id: number }) {
    this.held.push(message.id)
  }
  terminate() {
    this.ended = true
  }
  answer() {
    this.onmessage?.({ data: { id: this.held.shift(), data: new ArrayBuffer(32), count: 1 } })
  }
  fail() {
    this.onerror?.({ message: 'gone', preventDefault: () => undefined })
  }
}
const job = { type: 'stamps' } as unknown as LiveInkRequest
const setUp = (size: number) => {
  const made: FakeWorker[] = []
  const pool = new InkPool(() => {
    const worker = new FakeWorker()
    made.push(worker)
    return worker as unknown as Worker
  }, size)
  return { made, pool }
}

describe('the live map’s worker pool', () => {
  it('shares the tiles out and answers each', async () => {
    const { made, pool } = setUp(2)
    const tiles = [pool.make(job), pool.make(job), pool.make(job)]
    expect(made.map((worker) => worker.held.length)).toEqual([2, 1])
    made[1].answer()
    made[0].answer()
    made[0].answer()
    expect((await Promise.all(tiles)).map((tile) => tile?.count)).toEqual([1, 1, 1])
  })

  it('starts a failed worker again, and never leaves a tile waiting on a dead one', async () => {
    const { made, pool } = setUp(1)
    for (let failure = 0; failure < 3; failure++) {
      const tile = pool.make(job)
      made[failure].fail()
      await expect(tile).rejects.toThrow('gone')
      expect(made[failure].ended).toBe(true)
    }
    // Started twice again, then given up.
    expect(made).toHaveLength(3)
    await expect(pool.make(job)).rejects.toThrow('stopped')
  })

  it('lets go of what it holds when the map closes', async () => {
    const { made, pool } = setUp(1)
    const tile = pool.make(job)
    pool.close()
    expect(await tile).toBeNull()
    expect(made[0].ended).toBe(true)
  })
})
