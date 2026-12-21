'use dom'

import type { DOMProps } from 'expo/dom'
import { useEffect, useState, useMemo, useRef } from 'react'
import { wheelSound, type WheelChoice, type WheelSound } from '@/lib/mapApps/wheel'
import { SpinnerWheelCanvas } from '../../../../vendor/spinnerwheel/packages/spinner-wheel/src/components/SpinnerWheelCanvas'
import {
  createAudioManager,
  type AudioManager,
} from '../../../../vendor/spinnerwheel/packages/spinner-wheel/src/utils/audio'
import type { WheelSounds } from './wheelSounds'

type Props = {
  dom?: DOMProps
  choices: string
  spinning: boolean
  sound: WheelSound
  loadSounds(): Promise<WheelSounds>
  onReady(): Promise<void>
  onFinish(id: string): Promise<void>
}

/** The only code in the web view. No URL, map, location, file access or native module bridge. */
export default function WheelDOM({ choices, spinning, sound, loadSounds, onReady, onFinish }: Props) {
  // Each native prop update crosses a serialization boundary. Keep the canvas' input stable
  // when only the spin state changes, or its idle animation restarts during the draw.
  const entries = useMemo<WheelChoice[]>(() => JSON.parse(choices), [choices])
  const [scale, setScale] = useState(0.5)
  const audio = useRef<AudioManager | null>(null)
  // Load bundled audio once per canvas. Sending two base64 strings on each
  // prop update would also put them on the path from press to first frame.
  const [sounds, setSounds] = useState<WheelSounds>()
  const audible = sound !== 'off'
  useEffect(() => {
    if (!audible || sounds) return
    let live = true
    void loadSounds()
      .then((data) => {
        if (live) setSounds(data)
      })
      .catch(() => {}) // Drawing still works if audio is unavailable.
    return () => {
      live = false
    }
  }, [audible, sounds])
  const tick = sounds?.tick
  const celebration = sounds?.celebration
  useEffect(() => {
    if (sound === 'off' || !tick || !celebration) return
    const manager = createAudioManager(tick, celebration)
    const volume = wheelSound(sound)
    manager.setVolume(volume.tick, volume.winner)
    audio.current = manager
    return () => {
      audio.current = null
      manager.dispose()
    }
  }, [tick, celebration, sound])
  useEffect(() => {
    if (spinning) audio.current?.prepare()
  }, [spinning, tick, celebration])
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth, window.innerHeight) / 525)
    fit()
    window.addEventListener('resize', fit)
    void onReady()
    return () => window.removeEventListener('resize', fit)
  }, [])
  if (!entries.length) return null
  return (
    <div
      ref={(node) => {
        if (node) node.inert = true
      }}
      style={{ position: 'fixed', inset: 0, overflow: 'hidden', display: 'grid', placeItems: 'center' }}
    >
      <style>
        {
          'body,html {margin:0;overflow:hidden;background:transparent} .wheel-canvas.mobile-wheel {transform:none} .spin-btn-wrap .spinner-wheel-spin-button {width:82px;height:82px} .mobile-wheel .play-icon {width:36px;height:36px}'
        }{' '}
      </style>
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: 512,
          height: 512,
          transform: 'translate(-50%,-50%) scale(' + scale + ')',
        }}
      >
        <SpinnerWheelCanvas
          className="mobile-wheel"
          entries={entries}
          isSpinning={spinning}
          spinDuration={4}
          spinRevolutions={5}
          onTickSound={() => audio.current?.playTick()}
          onSpinComplete={(segment) => {
            audio.current?.playCelebration()
            const item = entries.find((e) => e.name === segment.fullText)
            if (item) void onFinish(item.id)
          }}
        />
      </div>
    </div>
  )
}
