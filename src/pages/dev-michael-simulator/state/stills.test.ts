import { zipSync, type Zippable } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@/lib/bytes'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { frameTimes } from '../core/observations'
import { linkFile, type FrameLink } from '../matching/links'
import { south, west } from '../matching/terrainElevation'
import { bundledAtom, openStillsAtom, readLinkFileAtom, stillsReaderAtom, stripAtom } from './atlas'
import { frameReaderAtom, type FrameRead } from './frames'
import { photoBindings } from './web/atlas'

// The file filter sees only a signature. No source images, recordings or camera files.
const signature = new Uint8Array([255, 216, 255, 224, 255, 217])
const fileName = (t: number) => 'frames/' + t + '.jpg'
const archive = (files: Zippable) => new Blob([zipSync(files, { level: 0 })])
const [first, second, third, fourth] = frameTimes
const registryForPhotos = () => testRegistry({ initialValues: photoBindings() })

afterEach(() => vi.unstubAllGlobals())

describe('Offline frame files', () => {
  it('reads the complete set through LocalFiles in film order, once per shot, and ignores unrelated ZIP files', async () => {
    const registry = registryForPhotos()
    const files = Object.fromEntries([...frameTimes].reverse().map((t) => [fileName(t), signature]))
    registry.set(openStillsAtom, archive({ ...files, 'Read me.txt': signature, 'frames/9999.jpg': signature }))
    const pack = await settledValue(registry, openStillsAtom)
    expect(pack.times).toEqual(frameTimes)
    const { read } = registry.get(frameReaderAtom)
    const unknown = { src: pack.src, time: first + 0.5, width: 128 }
    await expect(read(unknown, new AbortController().signal)).rejects.toThrow(/unavailable/)
    await expect(read({ ...unknown, src: 'https://example.invalid/' }, new AbortController().signal)).rejects.toThrow(
      /local video/,
    )
    registry.dispose()
  })

  it('offers optional estimates only for exact frames inside the same ZIP', async () => {
    const registry = registryForPhotos()
    const { open } = registry.get(stillsReaderAtom)
    const pack = async (file: string) =>
      open(
        await archive({
          [fileName(first)]: signature,
          'Trip review cameras.json': new TextEncoder().encode(file),
        }).arrayBuffer(),
      )
    const estimates = JSON.stringify({
      format: 'pgmaps-photo-cameras-v1',
      cases: [second, first].map((t) => ({
        photo: 'trip-frame-' + t * 1000 + 'ms',
        pose: { lng: -117, lat: 37, alt: 1250, bearing: 30, pitch: -10, roll: 3, hfov: 78, source: 'review-candidate' },
      })),
    })
    expect((await pack(estimates)).estimates?.map((c) => c.time)).toEqual([first])
    expect((await pack('not JSON')).estimates).toBeUndefined()
    expect((await pack('x'.repeat(256001))).times).toEqual([first])
    registry.dispose()
  })

  it('skips deflated entries, incorrect signatures, oversized files and unexpected names, without losing a valid pack', async () => {
    const registry = registryForPhotos()
    const tooLarge = new Uint8Array(2_000_001)
    tooLarge.set(signature)
    registry.set(
      openStillsAtom,
      archive({
        [fileName(first)]: signature,
        [fileName(second)]: [signature, { level: 6 }],
        [fileName(third)]: new Uint8Array([255, 216, 0]),
        [fileName(fourth)]: tooLarge,
        ['outside/' + fileName(third)]: signature,
      }),
    )
    const pack = await settledValue(registry, openStillsAtom)
    expect(pack.times).toEqual([first])
    const { open } = registry.get(stillsReaderAtom)
    await expect(open(await archive({ 'other.jpg': signature }).arrayBuffer())).rejects.toThrow(/No matched frames/)
    await expect(open(new ArrayBuffer(4))).rejects.toThrow()
    const replacement = await open(await archive({ [fileName(first)]: signature }).arrayBuffer())
    expect(replacement.src).not.toBe(pack.src)
    await expect(
      registry.get(frameReaderAtom).read({ src: pack.src, time: first, width: 128 }, new AbortController().signal),
    ).rejects.toThrow(/unavailable/)
    registry.dispose()
  })

  it('filters bundled stills, decodes only a requested thumbnail and closes each bitmap even after cancellation', async () => {
    const textContent = JSON.stringify({ [second]: toBase64(signature), 9999: toBase64(signature) })
    const close = vi.fn()
    const bitmap = vi.fn(async (_image: Blob, options: ImageBitmapOptions) => ({
      width: options.resizeWidth,
      height: options.resizeHeight,
      close,
    }))
    const drawImage = vi.fn()
    const getImageData = vi.fn((_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(4 * width * height),
    }))
    vi.stubGlobal('createImageBitmap', bitmap)
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'pgmaps-trip-stills' ? { textContent } : null),
      createElement: () => ({ getContext: () => ({ drawImage, getImageData }) }),
    })
    const registry = registryForPhotos()
    const pack = registry.get(bundledAtom)!
    expect(pack.times).toEqual([second])
    expect(bitmap).not.toHaveBeenCalled()
    const { read } = registry.get(frameReaderAtom)
    const request = { src: pack.src, time: second, width: 128 }
    const controller = new AbortController()
    const pixels = await read(request, controller.signal)
    expect([pixels.width, pixels.height]).toEqual([128, 72])
    expect(bitmap.mock.calls[0][0].type).toBe('image/jpeg')
    expect(close).toHaveBeenCalledTimes(1)
    await expect(read(request, controller.signal)).resolves.toBe(pixels)
    expect(bitmap).toHaveBeenCalledTimes(1)
    const pending = read({ ...request, width: 2400 }, controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow()
    expect(bitmap.mock.calls[1][1]).toMatchObject({ resizeWidth: 1280, resizeHeight: 720 })
    expect(close).toHaveBeenCalledTimes(2)
    expect(drawImage).toHaveBeenCalledTimes(1)
    await expect(read(request, controller.signal)).rejects.toThrow()
    const { open } = registry.get(stillsReaderAtom)
    const openPack = () => open(archiveBytes)
    const archiveBytes = await archive({ [fileName(second)]: signature }).arrayBuffer()
    const replacement = { ...request, src: (await openPack()).src }
    const signal = new AbortController().signal
    expect(await read(replacement, signal)).not.toBe(pixels)
    await openPack()
    await expect(read(replacement, signal)).rejects.toThrow(/unavailable/)
    registry.dispose()
  })

  it('round trips personal marks through the local file service and rejects oversized files before opening them', async () => {
    const registry = registryForPhotos()
    const mark: FrameLink = {
      id: 'test',
      title: 'Ridge',
      note: 'Likely crest',
      x: 40,
      y: 53,
      point: [west + 1, south + 1],
      time: second,
      use: 'area',
    }
    registry.set(readLinkFileAtom, new Blob([linkFile([mark])]))
    expect(await settledValue(registry, readLinkFileAtom)).toEqual([mark])
    registry.set(readLinkFileAtom, { size: 8_000_001 })
    await expect(settledValue(registry, readLinkFileAtom)).rejects.toThrow(/8 MB/)
    registry.set(openStillsAtom, { size: 96_000_001 })
    await expect(settledValue(registry, openStillsAtom)).rejects.toThrow(/96 MB/)
    registry.dispose()
  })
})

describe('Photo strip', () => {
  const requests = frameTimes.slice(0, 14).map((time) => ({ src: 'preview', time, width: 128 }))
  const pixels = { width: 128, height: 72, data: new Uint8ClampedArray(4 * 128 * 72) }

  it('keeps two reads in flight and preserves neighbouring thumbnails when one fails', async () => {
    let active = 0,
      peak = 0
    const registry = testRegistry()
    registry.set(frameReaderAtom, {
      decode: () => '',
      read: async ({ time }) => {
        peak = Math.max(++active, peak)
        await new Promise((resolve) => setTimeout(resolve, 0))
        active--
        if (time === second) throw Error('Missing thumbnail')
        return pixels
      },
    })
    registry.set(stripAtom, requests)
    const result = await settledValue(registry, stripAtom)
    expect(peak).toBe(2)
    expect(result.map((r) => r?.request.time)).toEqual(requests.map((r) => (r.time === second ? undefined : r.time)))
    registry.dispose()
  })

  it('aborts pending decoders when a different strip is requested', async () => {
    let bothStarted: () => void
    const started = new Promise<void>((resolve) => {
      bothStarted = resolve
    })
    const stale: AbortSignal[] = []
    const registry = testRegistry()
    registry.set(frameReaderAtom, {
      decode: () => '',
      read: async ({ src }: FrameRead, signal) => {
        if (src === 'next') return pixels
        stale.push(signal)
        if (stale.length === 2) bothStarted()
        return await new Promise<never>((_, reject) =>
          signal.addEventListener('abort', () => reject(Error('Cancelled')), { once: true }),
        )
      },
    })
    registry.set(stripAtom, requests)
    await started
    const next = { ...requests[0], src: 'next' }
    registry.set(stripAtom, [next])
    expect((await settledValue(registry, stripAtom)).map((r) => r?.request)).toEqual([next])
    expect(stale.map((signal) => signal.aborted)).toEqual([true, true])
    registry.dispose()
  })
})
