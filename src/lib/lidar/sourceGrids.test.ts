import { expect, it, vi } from 'vitest'
import { readAnalysisGrid, readSourceGrid } from './sourceGrids'

it('cancels a stalled ground read after the checksum and retries without interrupting another reader', async () => {
  const base = 'https://example.invalid/ground/'
  const name = 'ground-confidence.tif'
  const hash = 'b'.repeat(64)
  const read = async () => Response.json({ [name]: { sha256: hash } })
  const workers: GridWorker[] = []
  class GridWorker {
    terminate = vi.fn()
    onmessage!: (event: { data: { grid: unknown } }) => void
    postMessage() {
      workers.push(this)
    }
  }
  vi.stubGlobal('Worker', GridWorker)
  try {
    const first = new AbortController()
    const pending = readAnalysisGrid(base, name, read, first.signal)
    await vi.waitFor(() => expect(workers).toHaveLength(1))
    first.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0].terminate).toHaveBeenCalledOnce()

    const second = new AbortController()
    const retry = readAnalysisGrid(base, name, read, second.signal)
    await vi.waitFor(() => expect(workers).toHaveLength(2))
    const savedMap = readSourceGrid(base, name, hash)
    second.abort()
    await expect(retry).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[1].terminate).not.toHaveBeenCalled()
    const grid = { width: 1 }
    workers[1].onmessage({ data: { grid } })
    await expect(savedMap).resolves.toBe(grid)
    await expect(readAnalysisGrid(base, name, read)).resolves.toBe(grid)
    expect(workers).toHaveLength(2)
    expect(workers[1].terminate).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
  }
})
