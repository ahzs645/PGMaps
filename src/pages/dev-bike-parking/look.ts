import { firmness } from '@/lib/cityAccess/testRuns'
import type { Stage } from '@/lib/bikeParking/types'
import { FIRMNESS_LABEL } from '../dev-city-access/look'

export const STAGE_LOOK: Record<Stage, { label: string; color: string }> = {
  1: { label: 'First', color: '#0b5394' },
  2: { label: 'Once those fill', color: '#d95f02' },
  3: { label: 'Later', color: '#6b7280' },
}
export const DOOR_COLOR = '#a16207'
export const heldText = (held: number) => FIRMNESS_LABEL[firmness(held)]
