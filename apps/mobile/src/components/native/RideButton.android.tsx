import { RoundButton } from '../MapChrome'
import type { RideButtonProps } from './RideButton.types'

export const nativeThumbs = false
export function RideButton(props: RideButtonProps) {
  if ('caption' in props) return null
  return <RoundButton symbol={props.action} label={props.label} onPress={props.onPress} />
}
