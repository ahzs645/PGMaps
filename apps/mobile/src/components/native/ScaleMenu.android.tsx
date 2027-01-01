import { useState } from 'react'
import { Box, DropdownMenu, DropdownMenuItem, Text } from '@expo/ui/jetpack-compose'
import { combinedClickable, padding, semantics, testID } from '@expo/ui/jetpack-compose/modifiers'
import { scaleGroups } from '@/lib/mapApps/scale'
import { ScaleSample } from '../ScaleMark'
import type { ScaleMenuProps } from './ScaleMenu.types'

export function ScaleMenu({ children, title, settings, onChange }: ScaleMenuProps) {
  const [open, setOpen] = useState(false)
  const show = () => setOpen(true)
  return (
    <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
      <DropdownMenu.Trigger>
        <Box
          modifiers={[
            testID('map-scale'),
            semantics({ contentDescription: title }),
            combinedClickable({ onClick: show, onLongClick: show }),
          ]}
        >
          {children}
        </Box>
      </DropdownMenu.Trigger>
      <DropdownMenu.Items>
        {scaleGroups(settings, onChange).flatMap((group) => [
          <Text key={group.id} modifiers={[padding(16, 8, 16, 8)]} style={{ fontWeight: '600', fontSize: 14 }}>
            {group.label}
          </Text>,
          ...group.choices.map((choice) => (
            <DropdownMenuItem
              key={choice.id}
              onClick={() => {
                setOpen(false)
                choice.onPress()
              }}
            >
              <DropdownMenuItem.Text>
                <Text>{choice.selected ? '✓  ' + choice.label : choice.label}</Text>
              </DropdownMenuItem.Text>
              {'preview' in choice ? (
                <DropdownMenuItem.TrailingIcon>
                  <ScaleSample design={choice.preview} />
                </DropdownMenuItem.TrailingIcon>
              ) : null}
            </DropdownMenuItem>
          )),
        ])}
      </DropdownMenu.Items>
    </DropdownMenu>
  )
}
