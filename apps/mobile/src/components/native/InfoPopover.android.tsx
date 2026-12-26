import { useState } from 'react'
import { Linking } from 'react-native'
import { Host, DropdownMenu, DropdownMenuItem, Text } from '@expo/ui/jetpack-compose'
import { padding, width } from '@expo/ui/jetpack-compose/modifiers'
import { useHostTheme } from './hostTheme.android'
import { IconAction } from './IconAction.android'
import type { InfoPopoverProps } from './InfoPopover.types'

export function InfoPopover({ label, description, links }: InfoPopoverProps) {
  const [open, setOpen] = useState(false)
  const host = useHostTheme()
  return (
    <Host {...host} matchContents>
      <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
        <DropdownMenu.Trigger>
          <IconAction name={{ ios: 'info.circle', android: 'info' }} label={label} onPress={() => setOpen(true)} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Items>
          {/* The menu takes its widest line's width: a sentence left alone would stretch it across the
              screen. 12 is a menu row's own inset. */}
          <Text modifiers={[width(280), padding(12, 8, 12, 8)]}>{description}</Text>
          {links.map((link) => (
            <DropdownMenuItem
              key={link.url}
              onClick={() => {
                setOpen(false)
                void Linking.openURL(link.url)
              }}
            >
              <DropdownMenuItem.Text>
                <Text>{link.title}</Text>
              </DropdownMenuItem.Text>
            </DropdownMenuItem>
          ))}
        </DropdownMenu.Items>
      </DropdownMenu>
    </Host>
  )
}
