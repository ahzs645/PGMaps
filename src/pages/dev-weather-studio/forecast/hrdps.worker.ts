import initialize, { type Module } from '@cornerstonejs/codec-openjpeg/decodewasmjs'
import wasm from '@cornerstonejs/codec-openjpeg/decodewasm?url'
import type { HrdpsJob, HrdpsReply } from './hrdps'
import { decodeHrdps } from './hrdpsDecoder'
import { fetchHrdpsFrame, resolveHrdps, type HrdpsFrame } from './hrdpsFetch'
import { projectHrdps } from './hrdpsProjection'
import type { ForecastGrid } from './types'

async function readFrame(frame: HrdpsFrame, grid: ForecastGrid, codec: Module, signal: AbortSignal) {
  const files = await fetchHrdpsFrame(frame, signal)
  const { issued, leadHours } = frame
  return projectHrdps(
    grid,
    decodeHrdps(files.UGRD, 'UGRD', codec, issued, leadHours),
    decodeHrdps(files.VGRD, 'VGRD', codec, issued, leadHours),
    decodeHrdps(files.PRMSL, 'PRMSL', codec, issued, leadHours),
  )
}

self.onmessage = async ({ data: { grid, now } }: MessageEvent<HrdpsJob>) => {
  try {
    // Terminating this dedicated worker cancels its requests and releases the
    // WASM heap. Keep only the projected grid between the three download steps.
    const signal = new AbortController().signal
    const { issued, times, frames } = await resolveHrdps(signal, now)
    const codec = await initialize({ locateFile: () => wasm, print: () => undefined })
    const slices = []
    for (const frame of frames) slices.push(await readFrame(frame, grid, codec, signal))
    const transfer = slices.flatMap(({ u, v, pressure }) => [u.buffer, v.buffer, pressure.buffer])
    self.postMessage({ issued, times, slices } satisfies HrdpsReply, { transfer })
  } catch (cause) {
    const error =
      cause instanceof TypeError
        ? 'The HRDPS mirror or decoder is unreachable. Check the connection or choose a replay.'
        : cause instanceof Error
          ? cause.message
          : 'Could not decode this HRDPS forecast.'
    self.postMessage({ error } satisfies HrdpsReply)
  }
}
