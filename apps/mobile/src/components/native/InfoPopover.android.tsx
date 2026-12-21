import { useState } from 'react'
import { Linking } from 'react-native'
import { Host, DropdownMenu, DropdownMenuItem, IconButton, RNHostView, Text } from '@expo/ui/jetpack-compose'
import { padding, semantics } from '@expo/ui/jetpack-compose/modifiers'
import { RowIcon } from './RowIcon'
import type { InfoPopoverProps } from './InfoPopover.types'

export function InfoPopover({ label, description, links }: InfoPopoverProps) {
  const [open, setOpen] = useState(false)
  return (
    <Host matchContents>
      <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
        <DropdownMenu.Trigger>
          <IconButton onClick={() => setOpen(true)} modifiers={[semantics({ contentDescription: label })]}>
            <RNHostView matchContents>
              <RowIcon name={{ ios: 'info.circle', android: 'info' }} />
            </RNHostView>
          </IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Items>
          <Text modifiers={[padding(16, 8, 16, 8)]}>{description}</Text>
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
