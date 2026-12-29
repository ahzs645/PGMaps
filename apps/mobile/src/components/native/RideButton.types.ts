import type { ThumbPhase } from '../../ski/rideControls'

export type RideButtonProps = {
  label: string
  prominent?: boolean
} & (
  | { action: 'pause' | 'play' | 'options' | 'retry' | 'pack' | 'cancel' | 'search' | 'area'; onPress(): void }
  | { action: 'wing' | 'lift'; caption: string; onPress(): void }
  | { action: 'boost' | 'grab' | 'jump'; caption: string; meter?: number; onHold(phase: ThumbPhase): void }
)
