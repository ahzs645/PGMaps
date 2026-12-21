import { requireNativeView, requireOptionalNativeModule } from 'expo'
import type { NativeSyntheticEvent, ViewProps } from 'react-native'
import { mapControlSize, RoundButton } from '../MapChrome'
import { useTheme } from '../theme'
import type { ThumbPhase } from '../../ski/rideControls'
import type { RideButtonProps } from './RideButton.types'

type NativeProps = ViewProps & {
  identifier: string
  spokenLabel: string
  symbol: string
  caption: string
  prominent: boolean
  accent: string
  hold: boolean
  meter: number
  onPhase(event: NativeSyntheticEvent<{ phase: ThumbPhase | 'tap' }>): void
}

// A development client built before this module can still ride with the game's thumb controls.
const Button = requireOptionalNativeModule('PGMapsRideButton')
  ? requireNativeView<NativeProps>('PGMapsRideButton')
  : null
export const nativeThumbs = !!Button
const symbols = {
  cancel: 'xmark',
  search: 'magnifyingglass',
  area: 'viewfinder',
  pause: 'pause.fill',
  play: 'play.fill',
  retry: 'arrow.clockwise',
  pack: 'map',
  options: 'ellipsis',
  wing: 'wind',
  boost: 'bolt.fill',
  grab: 'arrow.triangle.2.circlepath',
  jump: 'arrow.up',
  lift: '',
}

export function RideButton(props: RideButtonProps) {
  const theme = useTheme()
  if (!Button) {
    if ('caption' in props) return null
    return <RoundButton symbol={props.action} label={props.label} onPress={props.onPress} />
  }
  const { action } = props
  const lift = action === 'lift'
  const side = 'caption' in props && !lift ? 68 : mapControlSize
  return (
    <Button
      style={{ width: lift ? 148 : side, height: side }}
      identifier={'ski-' + action}
      spokenLabel={props.label}
      symbol={action === 'grab' && props.caption === 'Grab' ? 'hand.raised.fill' : symbols[action]}
      caption={'caption' in props ? props.caption : ''}
      prominent={!!props.prominent}
      accent={theme.tint}
      hold={'onHold' in props}
      meter={'meter' in props ? (props.meter ?? -1) : -1}
      onPhase={({ nativeEvent: { phase } }) => {
        if ('onHold' in props) {
          if (phase !== 'tap') props.onHold(phase)
        } else if (phase === 'tap') props.onPress()
      }}
    />
  )
}
