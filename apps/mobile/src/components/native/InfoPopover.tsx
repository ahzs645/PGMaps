import { useState } from 'react'
import { Linking, useWindowDimensions } from 'react-native'
import { Button, Image, Popover, Text, VStack, Host } from '@expo/ui/swift-ui'
import {
  accessibilityLabel,
  buttonStyle,
  contentShape,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  padding,
  shapes,
} from '@expo/ui/swift-ui/modifiers'
import { useTheme } from '../theme'
import type { InfoPopoverProps } from './InfoPopover.types'

export function InfoPopover({ label, description, links }: InfoPopoverProps) {
  const [open, setOpen] = useState(false)
  const { width } = useWindowDimensions()
  const theme = useTheme()
  return (
    <Host matchContents>
      <Popover isPresented={open} onIsPresentedChange={setOpen}>
        <Popover.Trigger>
          <Button
            onPress={() => setOpen(true)}
            modifiers={[accessibilityLabel(label), buttonStyle('plain'), contentShape(shapes.rectangle())]}
          >
            <Image
              systemName="info.circle"
              size={19}
              modifiers={[foregroundStyle(theme.tint), frame({ width: 44, height: 44 })]}
            />
          </Button>
        </Popover.Trigger>
        <Popover.Content>
          <VStack
            spacing={6}
            alignment="leading"
            modifiers={[frame({ width: Math.min(254, width - 84) }), padding({ all: 16 })]}
          >
            <Text modifiers={[font({ textStyle: 'subheadline' }), fixedSize({ horizontal: false, vertical: true })]}>
              {description}
            </Text>
            {links.map((link) => (
              <Button
                key={link.url}
                onPress={() => {
                  setOpen(false)
                  void Linking.openURL(link.url)
                }}
                modifiers={[buttonStyle('plain')]}
              >
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline', weight: 'semibold' }),
                    foregroundStyle(theme.tint),
                    frame({ minHeight: 34 }),
                  ]}
                >
                  {link.title}
                </Text>
              </Button>
            ))}
          </VStack>
        </Popover.Content>
      </Popover>
    </Host>
  )
}
