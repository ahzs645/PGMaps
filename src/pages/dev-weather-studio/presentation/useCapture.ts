import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { downloadBlob } from '@/lib/download'
import {
  captureError,
  frameRates,
  prepareCapture,
  record,
  recordingType,
  snapshot,
  type FrameRate,
  type Recording,
} from './capture'
import { microphoneAvailable, requestMicrophone } from './microphone'
import { openOutput } from './output'
import { renderReplay, type ReplayProgress } from './replayFrames'
import { archiveScene, type ReplayOutput, type ReplayPlan } from './replayPlan'
import type { Scene } from './types'

export function useCapture(scene: Scene, inkRef: RefObject<HTMLCanvasElement | null>) {
  const [videoType] = useState(() => recordingType())
  const [narrationType] = useState(() => (microphoneAvailable() ? recordingType(true) : null))
  const [sound, setSound] = useState<'silent' | 'microphone'>('silent')
  const [requesting, setRequesting] = useState(false)
  const microphone = sound === 'microphone'
  const mime = microphone ? narrationType : videoType
  const [fps, setFps] = useState<FrameRate>(frameRates[0])
  const format = mime?.startsWith('video/webm') ? 'WebM' : mime ? 'MP4' : null
  const current = useRef(scene)
  useLayoutEffect(() => {
    current.current = scene
  })
  const recorder = useRef<Recording | null>(null)
  const pending = useRef<symbol | null>(null)
  const preparing = useRef<AbortController | null>(null)
  const archive = useRef<AbortController | null>(null)
  const output = useRef<ReturnType<typeof openOutput> | null>(null)
  const [outputOpen, setOutputOpen] = useState(false)
  const [progress, setProgress] = useState<ReplayProgress | null>(null)
  const [recordingSince, setRecordingSince] = useState<number | 'starting' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [last, setLast] = useState<{ name: string; blob: Blob } | null>(null)

  useEffect(
    () => () => {
      pending.current = null
      preparing.current?.abort()
      archive.current?.abort()
      archive.current = null
      output.current?.dispose()
      output.current = null
      recorder.current?.dispose()
    },
    [],
  )

  function toggleOutput() {
    if (output.current) {
      output.current.dispose()
      output.current = null
      setOutputOpen(false)
      return
    }
    setError('')
    try {
      output.current = openOutput(
        // The archive temporarily takes over the clock. Hold the last live
        // frame while exporting so the audience never sees this stepping.
        () => (archive.current ? null : current.current),
        () => inkRef.current,
        (reason) => {
          output.current = null
          setOutputOpen(false)
          if (reason) setError(captureError(reason))
        },
      )
      setOutputOpen(true)
    } catch (reason) {
      setError(captureError(reason))
    }
  }

  function finish(blob?: Blob, filename?: string) {
    pending.current = null
    recorder.current = null
    setRequesting(false)
    if (microphone && !archive.current && !blob?.type.startsWith('image/')) setSound('silent')
    setRecordingSince(null)
    setSaving(false)
    if (blob) {
      const name =
        filename ??
        'pgmaps-' + scene.mode + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + blob.type.split('/')[1]
      setLast({ name, blob })
      try {
        downloadBlob(blob, name)
      } catch (reason) {
        setError(captureError(reason))
      }
    }
  }

  function fail(reason: unknown) {
    setError(captureError(reason))
    finish()
  }

  async function begin(track?: MediaStreamTrack) {
    const task = new AbortController()
    preparing.current = task
    try {
      await prepareCapture(() => current.current, task.signal)
      task.signal.throwIfAborted()
      recorder.current = record(
        () => current.current,
        () => inkRef.current,
        () => setRecordingSince(performance.now()),
        finish,
        fail,
        fps,
        track,
      )
    } catch (reason) {
      if (track?.readyState === 'live') track.stop()
      if (!task.signal.aborted) fail(reason)
    } finally {
      if (preparing.current === task) preparing.current = null
    }
  }

  function startRecording() {
    if (preparing.current || recorder.current || pending.current || saving) return
    setError('')
    setRecordingSince('starting')
    if (!microphone) {
      begin()
      return
    }
    // The permission prompt may outlive the scene or a cancellation. In
    // that case release a late grant immediately without starting a recorder.
    const ticket = Symbol()
    pending.current = ticket
    setRequesting(true)
    requestMicrophone().then(
      (track) => {
        if (pending.current !== ticket) {
          track.stop()
          return
        }
        pending.current = null
        setRequesting(false)
        if (current.current.mode !== scene.mode || current.current.map !== scene.map) {
          track.stop()
          finish()
          return
        }
        begin(track)
      },
      (reason) => {
        if (pending.current === ticket) fail(reason)
      },
    )
  }

  function stopRecording() {
    if (pending.current || preparing.current) {
      preparing.current?.abort()
      preparing.current = null
      finish()
      return
    }
    if (!recorder.current) return
    if (recordingSince === 'starting') {
      recorder.current.dispose()
      finish()
      return
    }
    setSaving(true)
    recorder.current.stop()
  }

  async function savePng() {
    if (preparing.current || recorder.current || pending.current || saving) return
    setError('')
    setSaving(true)
    const task = new AbortController()
    preparing.current = task
    try {
      const png = await snapshot(
        () => current.current,
        () => inkRef.current,
        task.signal,
      )
      if (!task.signal.aborted) finish(png)
    } catch (reason) {
      if (!task.signal.aborted) fail(reason)
    } finally {
      if (preparing.current === task) preparing.current = null
    }
  }

  async function saveReplay(plan: ReplayPlan, output: ReplayOutput = { format: 'zip' }) {
    if (!scene.replay || archive.current || recorder.current || pending.current || saving) return
    const task = new AbortController()
    archive.current = task
    setSaving(true)
    setError('')
    setLast(null)
    setProgress({ done: 0, total: plan.indexes.length, time: scene.replay.layers.times[0] })
    try {
      const blob = await renderReplay(
        () => current.current,
        () => inkRef.current,
        plan,
        task.signal,
        setProgress,
        output,
      )
      task.signal.throwIfAborted()
      const suffix = output.format === 'zip' ? '-frames.zip' : '-timelapse.webm'
      finish(blob, 'pgmaps-' + archiveScene(scene.replay) + suffix)
    } catch (reason) {
      if (archive.current) {
        if (task.signal.aborted) finish()
        else fail(reason)
      }
    } finally {
      if (archive.current === task) {
        archive.current = null
        setProgress(null)
      }
    }
  }

  return {
    format,
    outputOpen,
    toggleOutput,
    fps,
    setFps,
    sound,
    setSound,
    canNarrate: !!narrationType,
    microphone,
    requesting,
    saving,
    error,
    last,
    savePng,
    saveReplay,
    cancelReplay: () => archive.current?.abort(),
    progress,
    recordingSince,
    startRecording,
    stopRecording,
  }
}
