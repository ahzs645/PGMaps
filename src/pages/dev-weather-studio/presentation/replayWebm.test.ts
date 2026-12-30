import { beforeEach, expect, it, vi } from 'vitest'
import { MAX_BYTES, replayPlan } from './replayPlan'
import { webmWriter } from './replayWebm'
import type { Scene } from './types'

// Keep the real browser encoder out of unit tests. Exercise the packet
// contract at the same boundary at which WebCodecs can drop or reorder data.
type Packet = { microsecondTimestamp: number; microsecondDuration: number; byteLength: number }
const encoder = vi.hoisted(() => ({
  probe: vi.fn(),
  configure: vi.fn<(canvas: HTMLCanvasElement, config: { onEncodedPacket: (packet: Packet) => void }) => void>(),
  add: vi.fn(),
  track: vi.fn(),
  start: vi.fn(),
  finalize: vi.fn(),
  cancel: vi.fn(async () => {}),
}))
vi.mock('mediabunny', () => ({
  canEncodeVideo: encoder.probe,
  Quality: class {},
  BufferTarget: class {
    buffer = new ArrayBuffer(8)
  },
  WebMOutputFormat: class {},
  Output: class {
    addVideoTrack = encoder.track
    start = encoder.start
    finalize = encoder.finalize
    cancel = encoder.cancel
  },
  CanvasSource: class {
    constructor(...args: Parameters<typeof encoder.configure>) {
      encoder.configure(...args)
    }
    add = encoder.add
  },
}))

const canvas = {} as HTMLCanvasElement
const scene = {} as Scene
const plan = replayPlan(4, 2, 961, 541, 'webm')!
function packet(index: number): Packet {
  return { microsecondTimestamp: index * 250_000, microsecondDuration: 250_000, byteLength: 1024 }
}
beforeEach(() => {
  vi.clearAllMocks()
  encoder.probe.mockReset().mockResolvedValue(true)
})

it('probes the exact even dimensions, falls back to VP9 and holds every selected frame', async () => {
  encoder.probe.mockResolvedValueOnce(false)
  const writer = await webmWriter(plan, 4, new AbortController().signal)
  expect(encoder.probe.mock.calls.map(([codec]) => codec)).toEqual(['vp8', 'vp9'])
  expect(encoder.probe).toHaveBeenCalledWith(
    'vp9',
    expect.objectContaining({
      width: 960,
      height: 540,
      frameRate: 4,
      latencyMode: 'quality',
      alpha: 'discard',
    }),
  )
  await writer.add(canvas, 0, scene)
  await writer.add(canvas, 1, scene)
  expect(encoder.configure).toHaveBeenCalledExactlyOnceWith(canvas, expect.objectContaining({ codec: 'vp9' }))
  expect(encoder.track).toHaveBeenCalledExactlyOnceWith(expect.anything(), { frameRate: 4 })
  expect(encoder.add.mock.calls).toEqual([
    [0, 0.25],
    [0.25, 0.25],
  ])
  const send = encoder.configure.mock.calls[0][1].onEncodedPacket
  send(packet(1))
  send(packet(0))
  expect(await writer.finish()).toMatchObject({ type: 'video/webm', size: 8 })
  expect(encoder.finalize).toHaveBeenCalledOnce()
})

it('offers ZIP when neither WebM codec is available and does not start the encoder', async () => {
  encoder.probe.mockResolvedValue(false)
  await expect(webmWriter(plan, 2, new AbortController().signal)).rejects.toThrow(/PNG ZIP/)
  expect(encoder.start).not.toHaveBeenCalled()
})

it('stops probing when cancelled even while the browser checks VP8', async () => {
  const controller = new AbortController()
  encoder.probe.mockImplementationOnce(async () => {
    controller.abort()
    return false
  })
  await expect(webmWriter(plan, 2, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(encoder.probe).toHaveBeenCalledOnce()
  expect(encoder.start).not.toHaveBeenCalled()
})

it.each(['missing', 'duplicate', 'shifted', 'unheld', 'oversize'])('refuses a %s frame', async (issue) => {
  const writer = await webmWriter(plan, 4, new AbortController().signal)
  await writer.add(canvas, 0, scene)
  await writer.add(canvas, 1, scene)
  const send = encoder.configure.mock.calls[0][1].onEncodedPacket
  send(packet(0))
  const next = packet(1)
  if (issue === 'missing') await expect(writer.finish()).rejects.toThrow(/every replay frame/)
  else {
    if (issue === 'duplicate') next.microsecondTimestamp = 0
    if (issue === 'shifted') next.microsecondTimestamp += 50_000
    if (issue === 'unheld') next.microsecondDuration = 0
    if (issue === 'oversize') next.byteLength = MAX_BYTES
    expect(() => send(next)).toThrow(issue === 'oversize' ? /64 MiB/ : /every replay frame/)
    writer.cancel?.()
    expect(encoder.cancel).toHaveBeenCalledOnce()
  }
})
