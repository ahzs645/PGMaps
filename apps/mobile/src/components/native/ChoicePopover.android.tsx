import { useState } from 'react'
import { Box, DropdownMenu, DropdownMenuItem, HorizontalDivider, Text } from '@expo/ui/jetpack-compose'
import { clickable, padding, semantics, testID as tagged } from '@expo/ui/jetpack-compose/modifiers'
import type { ChoicePopoverProps } from './ChoicePopover.types'

/** Material's menu: Android has no popover of its own. */
export function ChoicePopover({ testID, label, children, disabled = false, groups }: ChoicePopoverProps) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
      <DropdownMenu.Trigger>
        <Box
          modifiers={[
            tagged(testID),
            semantics({ contentDescription: label }),
            ...(disabled ? [] : [clickable(() => setOpen(true))]),
          ]}
        >
          {children}
        </Box>
      </DropdownMenu.Trigger>
      <DropdownMenu.Items>
        {groups.flatMap((group, i) => [
          ...(i ? [<HorizontalDivider key={group.id + '-line'} />] : []),
          ...(group.title
            ? [
                <Text key={group.id} modifiers={[padding(16, 8, 16, 8)]} style={{ fontWeight: '600', fontSize: 14 }}>
                  {group.title}
                </Text>,
              ]
            : []),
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
            </DropdownMenuItem>
          )),
        ])}
      </DropdownMenu.Items>
    </DropdownMenu>
  )
}
