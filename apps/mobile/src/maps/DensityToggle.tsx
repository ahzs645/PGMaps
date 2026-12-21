import { ListItem } from '@expo/ui'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'

export function DensityToggle({
  id,
  label,
  enabled,
  toggle,
}: {
  id: string
  label: string
  enabled: boolean
  toggle: () => void
}) {
  return (
    <ListItem testID={id} trailing={enabled ? <RowIcon name={ROW_ICONS.selected} /> : undefined} onPress={toggle}>
      {label}
    </ListItem>
  )
}
