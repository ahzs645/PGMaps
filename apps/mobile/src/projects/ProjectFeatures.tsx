import { useMemo } from 'react'
import { Keyboard } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import { Choose } from '../tools/controls'
import type { ToolProps } from '../tools/registry'
import { explorerRows, type Frame } from './sources'

export function ProjectFeatures({ frame, host }: { frame: Frame; host: ToolProps }) {
  const rows = useMemo(() => explorerRows(frame), [frame])
  if (!rows.length || !frame.explorer) return null
  const subject =
    frame.explorer === 'locations' ? 'research locations' : frame.explorer === 'pins' ? 'story pins' : 'areas'
  return (
    <Choose
      browse
      options={rows}
      label={rows.length.toLocaleString() + ' ' + subject}
      prompt={'Search ' + subject}
      onPick={(place) => {
        const camera = place.geometry && cameraFor(place.geometry)
        if (!camera) return
        Keyboard.dismiss()
        const target = place.geometry?.type === 'Point' ? { ...camera, z: 11 } : camera
        host.reader?.focusArea(target, 'half')
        host.preview(target)
      }}
    />
  )
}
