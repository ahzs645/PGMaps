import { useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { LiveContext, LiveMode } from './modes'
import { useDevices } from './useDevices'
import { useReadings, type Measure } from './useReadings'

const layers = [
  { value: 'temperature', label: 'Temperature' },
  { value: 'people', label: 'Occupancy' },
  { value: 'devices', label: 'Devices' },
] as const

/** What building systems would say: how warm the rooms are, how full, and which devices are working. */
export function useBuilding(context: LiveContext): LiveMode {
  const [layer, setLayer] = useState<Measure | 'devices'>('temperature')
  const { active } = context
  const switcher = <SegmentedControl label="Building layer" options={layers} value={layer} onChange={setLayer} />
  const devices = useDevices({ ...context, active: active && layer === 'devices' }, switcher)
  const measure = layer === 'devices' ? 'temperature' : layer
  const readings = useReadings({ ...context, active: active && layer !== 'devices' }, measure, switcher)
  return layer === 'devices' ? devices : readings
}
