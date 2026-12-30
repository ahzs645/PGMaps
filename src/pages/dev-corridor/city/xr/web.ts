import { useEffect, useState, type RefObject } from 'react'
import { useRead } from '@/lib/state/web/hooks'
import type { cityVR } from '.'
import type { VRStatus } from './session'
import { canPresentVR } from './state/web'

const copy: Record<VRStatus, [string, string]> = {
  checking: ['Enter VR', 'Checking for an immersive WebXR headset.'],
  unsupported: ['Enter VR', 'VR needs a compatible headset and a WebXR browser over HTTPS.'],
  ready: [
    'Enter VR',
    'Explore downtown on a VR tabletop. Rotate and scale with the sticks. Switch views with the trigger.',
  ],
  starting: ['Starting VR…', 'Continue in your headset.'],
  active: [
    'Exit VR',
    'Aim to move the lens. Use the sticks to rotate and scale, the trigger to switch views and grip to recenter. Exit here or in your headset.',
  ],
  ending: ['Ending VR…', 'Returning to the city.'],
  denied: ['Retry VR', 'VR permission was declined. The city is still available here.'],
  failed: ['Retry VR', 'Could not open the VR view. Check the headset connection and try again.'],
  ended: ['Enter VR', 'VR ended. Your previous camera is restored.'],
}

export function useCityVR(scene: RefObject<{ vr: ReturnType<typeof cityVR> } | null>, comparing: boolean) {
  const capability = useRead(canPresentVR(null))
  const { retry } = capability
  const [phase, setPhase] = useState<VRStatus>('ready')
  useEffect(() => {
    const xr = navigator.xr
    xr?.addEventListener?.('devicechange', retry)
    return () => xr?.removeEventListener?.('devicechange', retry)
  }, [retry])
  const running = phase === 'starting' || phase === 'active' || phase === 'ending'
  const status: VRStatus = running || capability.data ? phase : capability.loading ? 'checking' : 'unsupported'
  const [label, hint] = copy[status]
  const blocked = comparing && !running
  const disabled =
    blocked || status === 'checking' || status === 'unsupported' || status === 'starting' || status === 'ending'
  return {
    status,
    label,
    disabled,
    message: blocked && capability.data ? 'Close the building comparison before entering VR.' : hint,
    toggle() {
      if (disabled) return
      if (!scene.current) return setPhase('failed')
      scene.current.vr.toggle(setPhase)
    },
  }
}
