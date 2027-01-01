import type { ReactElement } from 'react'
import type { ScaleSettings } from '@/lib/mapApps/scale'

export interface ScaleMenuProps {
  children: ReactElement
  title: string
  settings: ScaleSettings
  onChange(settings: ScaleSettings): void
}
