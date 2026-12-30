// Named imports in a lazy module keep the media encoder off the normal
// map, live recording and PNG/ZIP paths.
import { BufferTarget, CanvasSource, Output, Quality, WebMOutputFormat, canEncodeVideo } from 'mediabunny'
import type { ReplayWriter } from './replayFrames'
import { MAX_BYTES, type ReplayPlan, type ReplayRate } from './replayPlan'

const incomplete = 'The encoder did not preserve every replay frame. Try PNG ZIP.'
const limit = 'The video would exceed 64 MiB. Choose a wider frame interval.'

export async function webmWriter(plan: ReplayPlan, rate: ReplayRate, signal: AbortSignal): Promise<ReplayWriter> {
  const { width, height, indexes } = plan
  const settings = {
    quality: new Quality({ quality: 'high', preferBitrate: true }),
    latencyMode: 'quality' as const,
    alpha: 'discard' as const,
  }
  const probe = { ...settings, width, height, frameRate: rate }
  let codec: 'vp8' | 'vp9' | undefined
  for (const candidate of ['vp8', 'vp9'] as const) {
    signal.throwIfAborted()
    if (await canEncodeVideo(candidate, probe)) {
      codec = candidate
      break
    }
  }
  signal.throwIfAborted()
  if (!codec) throw new Error('This browser cannot encode VP8 or VP9 at this size. Choose PNG ZIP.')

  const target = new BufferTarget()
  const output = new Output({ format: new WebMOutputFormat(), target })
  const durationUs = 1_000_000 / rate
  const received = new Uint8Array(indexes.length)
  let bytes = 0
  let video: CanvasSource | undefined
  return {
    async add(frame, ordinal) {
      if (!video) {
        video = new CanvasSource(frame, {
          ...settings,
          codec,
          keyFrameInterval: 2,
          onEncodedPacket(packet) {
            // Packets may arrive out of presentation order. Require exactly
            // one per selected step, including the last frame's full hold.
            const index = Math.round(packet.microsecondTimestamp / durationUs)
            if (
              received[index] !== 0 ||
              !packet.byteLength ||
              Math.abs(packet.microsecondTimestamp - index * durationUs) > 1 ||
              Math.abs(packet.microsecondDuration - durationUs) > 1
            )
              throw new Error(incomplete)
            received[index] = 1
            bytes += packet.byteLength
            // Reserve space for WebM track headers, clusters and seek cues.
            if (bytes > MAX_BYTES - 64 * 1024) throw new Error(limit)
          },
        })
        output.addVideoTrack(video, { frameRate: rate })
        await output.start()
        signal.throwIfAborted()
      }
      // CanvasSource snapshots the same compositor canvas on each add.
      // Await encoder backpressure before drawing over it. Times are seconds.
      await video.add(ordinal / rate, 1 / rate)
    },
    async finish() {
      await output.finalize()
      signal.throwIfAborted()
      if (!target.buffer?.byteLength || received.includes(0)) throw new Error(incomplete)
      if (target.buffer.byteLength > MAX_BYTES) throw new Error(limit)
      return new Blob([target.buffer], { type: 'video/webm' })
    },
    cancel() {
      // cancel() waits for a pending finalize(). Never hold the timeline
      // hostage to a stalled platform encoder after the user cancels.
      if (output.state !== 'finalized') void output.cancel().catch(() => {})
    },
  }
}
