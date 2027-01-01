import { createComposedRecorder } from '@/lib/mapRecording/canvasRecorder'
import { frameLoop } from '@/lib/three/stage'
import { documentTitle, titleFileStem } from '@/lib/documentTitle'
import type { Project } from '../model'
import type { DiagramViewer } from '../render/viewer'
import { clockText, solarDay } from '../sun'
import { dimensions, isGeometry, layouts, schedule, type Options } from './options'
import { geometryFile, zip } from './geometry'
import { sheet, stamp, type Session } from './boards'

export interface Output {
  blob: Blob
  name: string
  info: string
}
type Progress = (fraction: number) => void
type Size = ReturnType<typeof dimensions>
const image = (canvas: HTMLCanvasElement, format: string, quality: number) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        canvas.width = 1
        if (blob) resolve(blob)
        else reject(Error('The browser could not encode the picture. Try a smaller resolution.'))
      },
      format === 'png' ? 'image/png' : 'image/jpeg',
      quality,
    )
  })
const yieldTurn = () => new Promise<void>((done) => setTimeout(done, 0))
function forDate(p: Project, at: { date: string; minute: number }) {
  const clock = { ...p.clock, ...at }
  const day = solarDay(p.site, clock)
  if (day.actualDate !== at.date) throw Error('The local calendar skipped ' + at.date + '. Choose a different date.')
  return { ...p, clock: { ...clock, minute: day.at(at.minute).minute } }
}
const title = (p: Project) => documentTitle(p.title, p.name)

async function movie(
  batch: Session,
  p: Project,
  source: string,
  o: Options,
  size: Size,
  signal: AbortSignal,
  progress: Progress,
) {
  const recorder = createComposedRecorder({ ...size, fps: 24, maxDurationMs: o.duration * 1000 + 1000 })
  const { width, height } = recorder
  function frameAt(t: number) {
    const elapsed = t * o.duration * 1000
    const minute = Math.min(1439, Math.round(60 * (o.start + (o.end - o.start) * t)))
    const at = o.cycle ? { ...p, clock: { ...p.clock, minute } } : p
    const pose = { ...batch.pose, azimuth: batch.pose.azimuth + (o.orbit ? 360 * t : 0) }
    const frame = batch.capture({ p: at, pose, width, height, elapsed, hud: o.notes, animate: true })
    return stamp(frame, at, source)
  }
  // A dense site may take longer than a video frame to draw. Prepare the frames as
  // compressed stills before starting the real-time MediaRecorder clock on those devices.
  const frames: Blob[] = []
  const steps = Math.ceil(o.duration * 20)
  async function draw(t: number) {
    if (frames.length) {
      const bitmap = await createImageBitmap(frames[Math.min(steps, Math.round(t * steps))])
      try {
        recorder.drawFrame(bitmap)
      } finally {
        bitmap.close()
      }
    } else {
      const frame = frameAt(t)
      recorder.drawFrame(frame)
      frame.width = 1
    }
  }
  let failure: unknown
  let last = -1
  const loop = frameLoop(async () => {
    if (recorder.state !== 'recording') return
    try {
      const t = Math.min(1, recorder.elapsedMs / (o.duration * 1000))
      if (t === 1 || t - last >= 1 / (o.duration * 24)) {
        await draw(t)
        progress(o.smooth ? 0.8 + 0.2 * t : t)
        last = t
      }
      if (t >= 1) void recorder.stop().catch(() => {})
      else loop.request()
    } catch (err) {
      failure = err
      recorder.cancel()
    }
  })
  const cancel = () => recorder.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    if (o.smooth) {
      let bytes = 0
      for (let i = 0; i <= steps; i++) {
        signal.throwIfAborted()
        const frame = await image(frameAt(i / steps), 'jpeg', 0.94)
        bytes += frame.size
        if (bytes > 256 * 1024 * 1024)
          throw Error('Frame preparation exceeds 256 MB. Shorten the clip, reduce the size or record in real time.')
        frames.push(frame)
        progress((0.8 * (i + 1)) / (steps + 1))
      }
    }
    await draw(0)
    signal.throwIfAborted()
    recorder.start()
    loop.request()
    const video = await recorder.result
    return { blob: video.blob, extension: video.extension }
  } catch (err) {
    recorder.cancel()
    throw failure ?? err
  } finally {
    loop.stop()
    signal.removeEventListener('abort', cancel)
  }
}
async function pdfDocument(p: Project) {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(title(p))
  pdf.setCreator('PGMaps · Site diagram')
  return pdf
}
type PDF = Awaited<ReturnType<typeof pdfDocument>>
async function page(pdf: PDF, jpeg: Blob, { pdfWidth: w, pdfHeight: h }: Size) {
  const picture = await pdf.embedJpg(await jpeg.arrayBuffer())
  const scale = Math.min(w / picture.width, h / picture.height)
  const width = scale * picture.width,
    height = scale * picture.height
  pdf.addPage([w, h]).drawImage(picture, { width, height, x: (w - width) / 2, y: (h - height) / 2 })
}
const pdfBlob = async (pdf: PDF) => new Blob([Uint8Array.from(await pdf.save())], { type: 'application/pdf' })

/** Render the first requested sheet as a picture, including when the final output is a PDF. */
export async function preview(view: DiagramViewer, p: Project, source: string, o: Options, signal: AbortSignal) {
  const slot = schedule(p, o)[0]
  if (!slot) throw Error('Choose a month and time to preview.')
  const size = dimensions({ ...o, longSide: Math.min(1600, o.longSide) }, view)
  await yieldTurn()
  signal.throwIfAborted()
  const batch = view.batch()
  if (o.format === 'video' && o.cycle) slot.minute = Math.min(o.start * 60, 1439)
  try {
    return await image(sheet(batch, forDate(p, slot), source, o, size), 'png', 1)
  } finally {
    batch.close()
  }
}

export async function produce(
  view: DiagramViewer,
  p: Project,
  source: string,
  o: Options,
  signal: AbortSignal,
  progress: Progress,
): Promise<Output> {
  const stem = titleFileStem(title(p), 'diagram')
  const size = dimensions(o, view)
  const jobs = schedule(p, o)
  const files: Record<string, Uint8Array> = {}
  let total = 0
  const keep = async (name: string, blob: Blob) => {
    total += blob.size
    if (total > 384 * 1024 * 1024)
      throw Error('This batch is larger than 384 MB. Reduce the number of months or resolution.')
    files[name] = new Uint8Array(await blob.arrayBuffer())
  }
  if (!jobs.length) throw Error('Choose at least one month and time.')
  await yieldTurn()
  signal.throwIfAborted()
  if (isGeometry(o.format)) {
    const file = geometryFile(view.model, o, stem)
    return { ...file, name: stem + (o.format === 'obj' ? '-obj.zip' : '.' + o.format) }
  }
  const format = o.format
  const pdf = format === 'pdf' && (o.multiple || jobs.length === 1) ? await pdfDocument(p) : null
  signal.throwIfAborted()
  const batch = view.batch()
  const base = stem + '-' + o.layout
  const info = jobs.length + ' ' + (jobs.length === 1 ? 'sheet' : 'sheets') + ' · ' + size.width + ' × ' + size.height
  try {
    for (const [index, at] of jobs.entries()) {
      signal.throwIfAborted()
      progress(index / jobs.length)
      const project = forDate(p, at)
      const name = base + '-' + at.date + '-' + clockText(at.minute).replace(':', '')
      if (format === 'video') {
        const { blob, extension } = await movie(batch, project, source, o, size, signal, (t) =>
          progress((index + t) / jobs.length),
        )
        if (jobs.length === 1)
          return { blob, name: name + '.' + extension, info: o.duration + ' s · ' + extension.toUpperCase() }
        await keep(name + '.' + extension, blob)
        continue
      }
      const canvas = sheet(batch, project, source, o, size)
      const blob = await image(canvas, format, o.quality)
      signal.throwIfAborted()
      if (pdf) {
        total += blob.size
        if (total > 256 * 1024 * 1024)
          throw Error('This PDF is too large. Choose fewer sheets or a smaller resolution.')
        await page(pdf, blob, size)
      } else if (format === 'pdf') {
        const one = await pdfDocument(p)
        await page(one, blob, size)
        await keep(name + '.pdf', await pdfBlob(one))
      } else {
        const filename = name + (format === 'jpeg' ? '.jpg' : '.png')
        if (jobs.length === 1)
          return { blob, name: filename, info: layouts[o.layout] + ' · ' + size.width + ' × ' + size.height }
        await keep(filename, blob)
      }
      await yieldTurn()
    }
    signal.throwIfAborted()
    if (pdf) return { name: base + '.pdf', blob: await pdfBlob(pdf), info }
    return { name: base + '.zip', blob: zip(files), info: jobs.length + ' files' }
  } finally {
    batch.close()
  }
}
