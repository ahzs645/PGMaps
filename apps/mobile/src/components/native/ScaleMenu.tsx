import { memo, useState } from 'react'
import { useWindowDimensions } from 'react-native'
import { Button, Divider, HStack, Image, Popover, ScrollView, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import {
  accessibilityAddTraits,
  accessibilityHint,
  accessibilityLabel,
  buttonStyle,
  contentShape,
  font,
  foregroundStyle,
  frame,
  onLongPressGesture,
  padding,
  shapes,
} from '@expo/ui/swift-ui/modifiers'
import { scaleGroups } from '@/lib/mapApps/scale'
import { useLiveAction } from '../useLiveAction'
import { ScaleSample } from '../ScaleMark'
import { useTheme } from '../theme'
import type { ScaleMenuProps } from './ScaleMenu.types'

/** A standard Menu discards custom graphics and can reverse the actions above the trigger. */
export function ScaleMenu({ children, title, settings, onChange }: ScaleMenuProps) {
  const [open, setOpen] = useState(false)
  const change = useLiveAction(onChange)
  const show = () => setOpen(true)
  return (
    <Popover isPresented={open} onIsPresentedChange={setOpen}>
      <Popover.Trigger>
        <Button
          testID="map-scale"
          onPress={show}
          modifiers={[
            buttonStyle('plain'),
            contentShape(shapes.rectangle()),
            accessibilityLabel(title),
            accessibilityHint('Change scale units or design'),
            onLongPressGesture(show),
          ]}
        >
          {children}
        </Button>
      </Popover.Trigger>
      <Popover.Content>
        <ScaleChoices settings={settings} onChange={change} setOpen={setOpen} />
      </Popover.Content>
    </Popover>
  )
}

// Scale readings change while dragging. The choices and their design previews
// only change when units, design, theme or screen size change.
const ScaleChoices = memo(function ScaleChoices({
  settings,
  onChange,
  setOpen,
}: Pick<ScaleMenuProps, 'settings' | 'onChange'> & { setOpen(value: boolean): void }) {
  const { height, width, fontScale } = useWindowDimensions()
  const theme = useTheme()
  const groups = scaleGroups(settings, onChange)
  return (
    <ScrollView
      modifiers={[
        frame({ width: Math.min(288, width - 40), height: Math.min(height - 112, 356 * Math.max(1, fontScale)) }),
      ]}
    >
      <VStack spacing={0} modifiers={[padding({ horizontal: 18, vertical: 8 })]}>
        {groups.map((group, i) => (
          <VStack key={group.id} spacing={0}>
            {i ? <Divider /> : null}
            <Text
              modifiers={[
                font({ textStyle: 'subheadline', weight: 'semibold' }),
                foregroundStyle('secondary'),
                frame({ maxWidth: Infinity, minHeight: 36, alignment: 'leading' }),
                accessibilityAddTraits(['isHeader']),
              ]}
            >
              {group.label}
            </Text>
            {group.choices.map((choice) => (
              <Button
                key={choice.id}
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
                <HStack spacing={10} modifiers={[frame({ minHeight: 44 }), contentShape(shapes.rectangle())]}>
                  <Text modifiers={[font({ textStyle: 'body' })]}>{choice.label}</Text>
                  <Spacer />
                  {'preview' in choice ? <ScaleSample design={choice.preview} /> : null}
                  <VStack modifiers={[frame({ width: 20 })]}>
                    {choice.selected ? (
                      <Image systemName="checkmark" size={16} modifiers={[foregroundStyle(theme.tint)]} />
                    ) : null}
                  </VStack>
                </HStack>
              </Button>
            ))}
          </VStack>
        ))}
      </VStack>
    </ScrollView>
  )
})
