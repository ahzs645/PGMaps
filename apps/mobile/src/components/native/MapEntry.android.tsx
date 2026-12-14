import { useState } from 'react'
import { Box, DropdownMenu, DropdownMenuItem, Text } from '@expo/ui/jetpack-compose'
import { combinedClickable, semantics, testID } from '@expo/ui/jetpack-compose/modifiers'
import type { MapEntryProps } from './MapEntry.types'

export function MapEntry({ id, title, children, onPress, actions }: MapEntryProps) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
      <DropdownMenu.Trigger>
        <Box
          modifiers={[
            testID(id),
            semantics({ contentDescription: title }),
            combinedClickable({ onClick: onPress ?? (() => setOpen(true)), onLongClick: () => setOpen(true) }),
          ]}
        >
          {children}
        </Box>
      </DropdownMenu.Trigger>
      <DropdownMenu.Items>
        {actions.map((item) => (
          <DropdownMenuItem
            key={item.id}
            onClick={() => {
              setOpen(false)
              item.onPress()
            }}
          >
            <DropdownMenuItem.Text>
              <Text>{item.selected ? '✓  ' + item.label : item.label}</Text>
            </DropdownMenuItem.Text>
          </DropdownMenuItem>
        ))}
      </DropdownMenu.Items>
    </DropdownMenu>
  )
}
