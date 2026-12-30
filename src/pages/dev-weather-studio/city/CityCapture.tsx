import { Camera, Square, Video } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { downloadBlob } from '@/lib/download'
import { captureError, record, recordingType, snapshot, type Recording } from '../presentation/capture'
import type { Scene } from '../presentation/types'
import { MUNICIPAL_CREDIT } from './municipal'

interface Props {
  canvas: HTMLCanvasElement | null
  title: string
  stamp: string
  credit: string
  ready: boolean
  onBusyChange: (busy: boolean) => void
}

type Phase = 'idle' | 'starting' | 'recording' | 'saving'
const action = 'px-2 text-xs'

// Downloads travel without the source dialog. Include the municipal
// licence statement and a readable OSM URL directly on the image.
function captureCredit(credit: string) {
  const terms = credit.split(' · ').map((term) => (term === 'City of Prince George' ? MUNICIPAL_CREDIT : term))
  if (credit.includes('OpenStreetMap') && !credit.includes('openstreetmap.org/'))
    terms.push('https://www.openstreetmap.org/copyright')
  return terms.join(' · ')
}

export function CityCapture({ canvas, title, stamp, credit, ready, onBusyChange }: Props) {
  const [mime] = useState(() => recordingType())
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const status = useId()
  const active = useRef<{ stop: () => void; dispose: () => void } | null>(null)
  // The studio's single-canvas compositor works with either city renderer.
  // Only the simulation clock can change during a continuous recording.
  const scene: Scene = {
    mode: 'storm',
    map: null,
    stormCanvasRef: { current: canvas },
    title,
    timeLabel: stamp + ' · Illustrative simulation only',
    attribution: captureCredit(credit),
    presenting: false,
    onPresent: () => {},
    headline: '',
    placement: 'upper',
    clock: 'off',
    preset: 'screen',
    marked: false,
  }
  const current = useRef(scene)
  useLayoutEffect(() => {
    current.current = scene
  })
  useLayoutEffect(() => {
    active.current?.stop()
  }, [canvas, title, credit, ready])
  useLayoutEffect(() => () => active.current?.dispose(), [])
  const busy = phase !== 'idle'
  useLayoutEffect(() => {
    if (!busy) return
    onBusyChange(true)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])

  async function begin(video: boolean) {
    if (!ready || !canvas || active.current) return
    const task = new AbortController()
    const read = () => current.current
    let encoder: Recording | undefined
    let started = false
    let stopping = false
    function dispose() {
      task.abort()
      encoder?.dispose()
      active.current = null
    }
    function finish(blob?: Blob, reason?: unknown) {
      if (task.signal.aborted) return
      active.current = null
      setPhase('idle')
      if (!blob) return setError(captureError(reason))
      try {
        const date = new Date().toISOString().replace(/[:.]/g, '-')
        downloadBlob(blob, 'pgmaps-city-' + date + '.' + blob.type.split('/')[1])
      } catch (error) {
        setError(captureError(error))
      }
    }
    function stop() {
      if (stopping) return
      stopping = true
      if (encoder && started) {
        setPhase('saving')
        encoder.stop()
      } else {
        dispose()
        setPhase('idle')
      }
    }
    active.current = { dispose, stop }
    setError('')
    setPhase(video ? 'starting' : 'saving')
    try {
      if (!video) return finish(await snapshot(read, () => null, task.signal))
      encoder = record(
        read,
        () => null,
        () => {
          started = true
          setPhase('recording')
        },
        finish,
        (reason) => finish(undefined, reason),
        '24',
      )
    } catch (error) {
      finish(undefined, error)
    }
  }

  const recording = phase === 'starting' || phase === 'recording'
  const format = mime?.startsWith('video/webm') ? 'WebM' : 'MP4'
  const notes = {
    idle: mime
      ? 'PNG or silent ' + format + ' at up to 24 fps. Includes elapsed time and sources.'
      : 'Video recording is unavailable in this browser.',
    starting: 'Starting the video encoder…',
    recording: 'Recording silently. Keep this tab visible and save before leaving.',
    saving: 'Preparing your download…',
  }
  return (
    <SidebarSection title="Capture" headingLevel={3} className="space-y-2 bg-transparent px-0 py-3 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="field"
          touchSize="default"
          className={action}
          disabled={!ready || !canvas || busy}
          onClick={() => begin(false)}
        >
          <Camera /> Save PNG
        </Button>
        <Button
          variant={recording ? 'destructive' : 'outline'}
          size="field"
          touchSize="default"
          className={recording ? action + ' bg-red-700 text-white hover:bg-red-800' : action}
          aria-describedby={status}
          disabled={!recording && (!ready || !canvas || !mime || busy)}
          onClick={() => (recording ? active.current?.stop() : begin(true))}
        >
          {recording ? (
            <>
              <Square /> {phase === 'starting' ? 'Cancel start' : 'Stop & save'}
            </>
          ) : (
            <>
              <Video /> Record
            </>
          )}
        </Button>
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <p id={status} className="text-[11px] leading-4 text-muted-foreground" role="status">
        {notes[phase]}
      </p>
    </SidebarSection>
  )
}
