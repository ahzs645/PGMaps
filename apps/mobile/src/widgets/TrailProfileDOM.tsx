'use dom'

import type { DOMProps } from 'expo/dom'
import { TrailProfile } from '@/components/map/TrailProfile'

// Only the chart crosses into the bundled DOM view. Trail text, controls,
// forecast requests and the enclosing sheet stay in the native app.
type Props = {
  dom?: DOMProps
  samples: number[]
  color?: string
  distance: number
  relative: boolean
  dark: boolean
  reversed: boolean
  routeKey: string
}

export default function TrailProfileDOM({ samples, distance, relative, dark, reversed, routeKey, color }: Props) {
  return (
    <>
      <style>{'body{margin:0;background:transparent}'}</style>
      <TrailProfile
        key={routeKey + ':' + reversed}
        samples={samples}
        distance={distance}
        relative={relative}
        dark={dark}
        color={color}
      />
    </>
  )
}
