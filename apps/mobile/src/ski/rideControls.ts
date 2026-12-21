import type { RideCommand, RideControlState, RidePause, ThumbPhase } from '@hart-ski-hill/ride'
export type { RideControlState, RidePause, ThumbPhase }

export const preferRideEngine = process.env.EXPO_OS === 'ios'

const actions = [
  'pause',
  'resume',
  'photo',
  'replay',
  'tuner',
  'respawn',
  'map',
  'camera',
  'gear',
  'sound',
  'wind',
  'lamp',
  'falls',
  'wing',
  'lift',
] as const satisfies readonly RideCommand[]
type Tap = (typeof actions)[number]
export type FieldCommand = Tap | 'jump' | 'boost' | 'grab'
export type RideHandle = { command(action: unknown, phase?: unknown): void; startRun(id: unknown): void }
export type SendCommand = (action: FieldCommand, phase?: ThumbPhase) => void

function isTap(value: unknown): value is Tap {
  return actions.some((action) => action === value)
}

// Expo sends arbitrary JSON. Only presses and releases of the three thumb buttons carry a phase.
export function dispatchControl(send: SendCommand, action: unknown, phase?: unknown) {
  if (action === 'jump' || action === 'boost' || action === 'grab') {
    if (phase === 'down' || phase === 'up' || phase === 'cancel') send(action, phase)
  } else if (phase === undefined && isTap(action)) send(action)
}
