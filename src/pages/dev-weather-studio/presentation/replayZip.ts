import type JSZip from 'jszip'
import { MILTON_GFS_CYCLE } from '../forecast/milton'
import { BC_REPLAY_TIME } from '../forecast/types'
import { MILTON_CYCLE } from '../hazards/gefs'
import { TROPICAL_REPLAY } from '../hazards/milton'
import type { PairedTops } from '../radar-volume/types'
import { HOUR } from '../time'
import { bookmark } from './cameras'
import { exportCredits, visibleStormWinds } from './captions'
import { encodePng } from './capture'
import type { ReplayWriter } from './replayFrames'
import { archiveScene, displayedTime, fieldsVisible, MAX_BYTES, type ReplayPlan } from './replayPlan'
import type { ReplayControls, Scene } from './types'

const limit = 'The sequence would exceed 64 MiB. Choose a wider frame interval.'

// PNGs are already compressed. Stream STORE entries instead of building an
// extra contiguous ZIP byte buffer, and let cancellation stop the writer.
export function pack(zip: JSZip, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted()
    const stream = zip.generateInternalStream({ type: 'uint8array', compression: 'STORE', streamFiles: true })
    const chunks: BlobPart[] = []
    let bytes = 0
    function fail(error: unknown) {
      signal.removeEventListener('abort', cancel)
      stream.pause()
      chunks.length = 0
      reject(error)
    }
    function cancel() {
      fail(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    stream
      .on('error', fail)
      .on('data', (chunk) => {
        bytes += chunk.byteLength
        if (bytes > MAX_BYTES) fail(new Error(limit))
        else chunks.push(chunk as BlobPart)
      })
      .on('end', () => {
        signal.removeEventListener('abort', cancel)
        try {
          resolve(new Blob(chunks, { type: 'application/zip' }))
        } catch (error) {
          fail(error)
        }
      })
      .resume()
  })
}

const utc = (time?: number | null) => (time == null ? undefined : new Date(time).toISOString())

function sourceTimes(
  { layers, state }: ReplayControls,
  { surface, upper }: ReturnType<typeof visibleStormWinds>,
  companion?: PairedTops,
) {
  if (layers.clock === 'milton') {
    const { statuses, replay } = layers.hazards
    const axes = state.hazards.includes('tropical-axes')
    const convergence = state.convergence ? layers.marine.frame : null
    return {
      nhc: utc(statuses.hurricanes?.asOf),
      nhcCycle: utc(MILTON_CYCLE),
      nhcAdvisory: utc(TROPICAL_REPLAY.time),
      tropicalDiscussion: axes ? utc(statuses['tropical-axes']?.asOf) : undefined,
      atlanticDiscussion: axes ? utc(replay.atlantic?.issued) : undefined,
      eastPacificDiscussion: axes ? utc(replay.pacific?.issued) : undefined,
      atlanticAnalysis: axes ? utc(replay.atlantic?.analysis) : undefined,
      eastPacificAnalysis: axes ? utc(replay.pacific?.analysis) : undefined,
      waveMotion: axes && replay.motionAvailable ? utc(replay.motionTime) : undefined,
      convergence: utc(convergence?.time),
      convergenceRun: convergence ? utc(MILTON_GFS_CYCLE) : undefined,
      gefs: utc(replay.ensembleTime),
      gefsRun: replay.ensembleTime != null ? utc(MILTON_CYCLE) : undefined,
    }
  }
  const wind = {
    wind10m: utc(surface?.time),
    windRun: utc(surface?.issuedAt),
    upperWind: utc(upper?.time),
    upperWindRun: utc(upper?.issuedAt),
  }
  if (layers.cloudCase) {
    const grid = layers.satellite.grid
    return { goes: grid?.time, scanStart: grid?.startTime, scanEnd: grid?.endTime, ...wind }
  }
  if (layers.clock === 'volume') {
    const scan = layers.volume
    const sweep = layers.velocity ? scan?.velocity : undefined
    return {
      radar: scan?.time,
      // MRMS is a composite stamped with a single valid time.
      scanStart: scan?.endTime ? scan.time : undefined,
      scanEnd: scan?.endTime,
      velocity: sweep?.time,
      velocityEnd: sweep?.endTime,
      goes: companion?.time,
      goesScanStart: companion?.startTime,
      goesScanEnd: companion?.endTime,
      ...wind,
    }
  }
  const fields = layers.visibleFields ?? state.fields
  const frame = layers.mapFields && fieldsVisible(fields) ? layers.frame : null
  const { run } = layers
  if (layers.clock === 'forecast' && run?.model === 'hrdps_replay') {
    const profile = state.view === 'storm' ? layers.volume?.atmosphere : run.atmosphere?.(layers.index)
    return { forecast: utc(frame?.time ?? profile?.time), forecastRun: utc(profile?.issuedAt), ...wind }
  }
  const total = frame && ['precipitation', 'rain', 'snow'].includes(fields.scalar) ? frame : null
  return {
    forecast: utc(frame?.time),
    // The Pacific GFS archive starts at lead +3 h. The BC archive records
    // the retrieval hour only, not a single GEM or CAMS issue time.
    forecastRun:
      frame && run?.model === 'replay' && !layers.bcReplay ? utc(run.times[0] - run.stepHours * HOUR) : undefined,
    accumulationStart: total ? utc(total.time - total.accumulationHours * HOUR) : undefined,
    accumulationEnd: utc(total?.time),
    cams: state.cams ? utc(layers.cams.time) : undefined,
    archiveHour: layers.bcReplay ? utc(BC_REPLAY_TIME) : undefined,
  }
}

function interiorFields({ layers, state }: ReplayControls) {
  const { run } = layers
  if (layers.clock !== 'forecast' || run?.model !== 'hrdps_replay') return
  const source = { model: run.model, sourceUrl: run.sourceUrl }
  if (state.view === 'storm')
    return { ...source, humidityLevelsHpa: layers.volume?.atmosphere?.levels.map(({ level }) => level) }
  const fields = layers.visibleFields ?? state.fields
  const scalar = fields.opacity > 0 || fields.extremes ? fields.scalar : 'none'
  const level = layers.frame?.level
  const pressure = level && level !== 'surface' ? level + ' hPa' : undefined
  return {
    ...source,
    scalar,
    humidityLevel: scalar === 'humidity' ? (pressure ?? '2 m') : undefined,
    windLevel: fields.wind !== 'off' || scalar === 'wind' ? (pressure ?? '10 m') : undefined,
  }
}

function entry(name: string, i: number, time: number, scene: Scene) {
  const { replay } = scene
  const winds = visibleStormWinds(scene)
  const scan = replay?.layers.clock === 'volume' ? replay.layers.volume : undefined
  const companion = scene.mode === 'storm' && replay?.state.storm.cloudTops ? scan?.companion : undefined
  return {
    name,
    sourceIndex: i,
    validUTC: new Date(time).toISOString(),
    sourcesUTC: replay && sourceTimes(replay, winds, companion),
    radarSite: scan?.site,
    radarSource: scan?.sourceUrl,
    goesSite: companion?.site,
    goesSource: companion?.sourceUrl,
    forecast: replay && interiorFields(replay),
    windSources:
      winds.surface || winds.upper
        ? {
            wind10m: winds.surface?.sourceUrl,
            upperWind: winds.upper?.sourceUrl,
          }
        : undefined,
    waveMotionEstimate:
      replay?.layers.clock === 'milton' && replay.state.hazards.includes('tropical-axes')
        ? replay.layers.hazards.replay.motionAvailable
        : undefined,
    title: scene.title,
    credits: exportCredits(scene, winds),
    camera: bookmark(scene)?.camera,
  }
}

export async function zipWriter(source: ReplayControls, plan: ReplayPlan, signal: AbortSignal): Promise<ReplayWriter> {
  const { default: Zip } = await import('jszip')
  signal.throwIfAborted()
  const zip = new Zip()
  const { times, clock } = source.layers
  const { indexes, width, height } = plan
  const frames: ReturnType<typeof entry>[] = []
  let bytes = 0
  return {
    async add(canvas, ordinal, scene) {
      const index = indexes[ordinal]
      const time = scene.replay ? displayedTime(scene.replay, times[index]) : times[index]
      const name = 'frame-' + String(ordinal + 1).padStart(4, '0') + '.png'
      frames.push(entry(name, index, time, scene))
      const png = await encodePng(canvas)
      signal.throwIfAborted()
      bytes += png.size
      if (bytes > MAX_BYTES) throw new Error(limit)
      const data = await png.arrayBuffer()
      signal.throwIfAborted()
      zip.file(name, data, { date: new Date(time) })
    },
    finish() {
      const intervalSteps = indexes[1] - indexes[0]
      const manifest = {
        scene: archiveScene(source),
        clock,
        width,
        height,
        sourceFrames: times.length,
        intervalSteps,
        frames,
      }
      zip.file('manifest.json', JSON.stringify(manifest, null, 2), { date: new Date(times[indexes[0]]) })
      return pack(zip, signal)
    },
  }
}
