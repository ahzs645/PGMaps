'use dom'

import type { DOMProps } from 'expo/dom'
import { useEffect, useState, useMemo } from 'react'
import type { WheelChoice } from '@/lib/mapApps/wheel'
import { SpinnerWheelCanvas } from '../../../../vendor/spinnerwheel/packages/spinner-wheel/src/components/SpinnerWheelCanvas'

type Props = {
  dom?: DOMProps
  choices: string
  spinning: boolean
  onReady(): Promise<void>
  onStart(): Promise<void>
  onFinish(id: string): Promise<void>
}

/** The only code in the web view. No URL, map, location, file access or native module bridge. */
export default function WheelDOM({ choices, spinning, onReady, onStart, onFinish }: Props) {
  // Each native prop update crosses a serialization boundary. Keep the canvas' input stable
  // when only the spin state changes, or its idle animation restarts during the draw.
  const entries = useMemo<WheelChoice[]>(() => JSON.parse(choices), [choices])
  const [scale, setScale] = useState(0.5)
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth, window.innerHeight) / 525)
    fit()
    window.addEventListener('resize', fit)
    document.querySelector('button')?.setAttribute('aria-label', 'Spin')
    void onReady()
    return () => window.removeEventListener('resize', fit)
  }, [])
  if (!entries.length) return null
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', display: 'grid', placeItems: 'center' }}>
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
          onSpin={() => void onStart()}
          spinDuration={4}
          spinRevolutions={5}
          onSpinComplete={(segment) => {
            const item = entries.find((e) => e.name === segment.fullText)
            if (item) void onFinish(item.id)
          }}
        />
      </div>
    </div>
  )
}
