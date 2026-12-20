'use dom'

import type { DOMProps } from 'expo/dom'
import { TrackGraph } from '@/components/map/TrackGraph'

// As TrailProfileDOM: only the chart crosses into the DOM view; the statistics and controls stay native.
type Props = {
  dom?: DOMProps
  values: number[]
  span: number
  x: 'distance' | 'time'
  quantity: 'elevation' | 'speed'
  units: 'metric' | 'imperial'
  dark: boolean
}

export default function TrackGraphDOM({ values, span, x, quantity, units, dark }: Props) {
  return (
    <>
      <style>{'body{margin:0;background:transparent}'}</style>
      <TrackGraph values={values} span={span} x={x} quantity={quantity} units={units} dark={dark} />
    </>
  )
}
