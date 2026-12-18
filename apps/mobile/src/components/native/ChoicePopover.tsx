import { useState } from 'react'
import { useWindowDimensions } from 'react-native'
import { Button, Divider, HStack, Image, Popover, ScrollView, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import {
  accessibilityAddTraits,
  accessibilityLabel,
  buttonStyle,
  contentShape,
  disabled as disable,
  font,
  foregroundStyle,
  frame,
  padding,
  shapes,
} from '@expo/ui/swift-ui/modifiers'
import { useTheme } from '../theme'
import type { ChoicePopoverProps } from './ChoicePopover.types'

const ROW = 44
const HEADING = 32

/** The system popover, with an arrow to its button. */
export function ChoicePopover({ testID, label, children, disabled = false, groups }: ChoicePopoverProps) {
  const [open, setOpen] = useState(false)
  const { width, height, fontScale } = useWindowDimensions()
  const theme = useTheme()
  const rows = groups.reduce((sum, g) => sum + g.choices.length * ROW + (g.title ? HEADING : 1), 16)
  return (
    <Popover isPresented={open} onIsPresentedChange={setOpen}>
      <Popover.Trigger>
        <Button
          testID={testID}
          onPress={() => setOpen(true)}
          modifiers={[
            buttonStyle('plain'),
            contentShape(shapes.rectangle()),
            accessibilityLabel(label),
            disable(disabled),
          ]}
        >
          {children}
        </Button>
      </Popover.Trigger>
      <Popover.Content>
        <ScrollView
          modifiers={[
            frame({
              width: Math.min(232 * Math.max(1, Math.min(fontScale, 1.4)), width - 40),
              height: Math.min(height - 160, rows * Math.max(1, fontScale)),
            }),
          ]}
        >
          <VStack spacing={0} modifiers={[padding({ horizontal: 18, vertical: 8 })]}>
            {groups.map((group, i) => (
              <VStack key={group.id} spacing={0}>
                {i ? <Divider /> : null}
                {group.title ? (
                  <Text
                    modifiers={[
                      font({ textStyle: 'subheadline', weight: 'semibold' }),
                      foregroundStyle('secondary'),
                      frame({ maxWidth: Infinity, minHeight: HEADING, alignment: 'leading' }),
                      accessibilityAddTraits(['isHeader']),
                    ]}
                  >
                    {group.title}
                  </Text>
                ) : null}
                {group.choices.map((choice) => (
                  <Button
                    key={choice.id}
                    testID={testID + '-' + choice.id}
                    onPress={() => {
                      setOpen(false)
                      choice.onPress()
                    }}
                    modifiers={[
                      buttonStyle('plain'),
                      accessibilityLabel(choice.label),
                      ...(choice.selected ? [accessibilityAddTraits(['isSelected'])] : []),
                    ]}
                  >
                    <HStack spacing={10} modifiers={[frame({ minHeight: ROW }), contentShape(shapes.rectangle())]}>
                      <Text modifiers={[font({ textStyle: 'body' })]}>{choice.label}</Text>
                      <Spacer />
                      {choice.selected ? (
                        <Image systemName="checkmark" size={16} modifiers={[foregroundStyle(theme.tint)]} />
                      ) : null}
                    </HStack>
                  </Button>
                ))}
              </VStack>
            ))}
          </VStack>
        </ScrollView>
      </Popover.Content>
    </Popover>
  )
}
