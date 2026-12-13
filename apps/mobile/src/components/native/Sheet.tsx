import { useWindowDimensions } from 'react-native'
import { FullScreen } from './FullScreen'
import { usePreview } from '../../dev/usePreview'
import {
  VStack,
  ProgressView,
  TextField,
  Text,
  HStack,
  BottomSheet,
  Button,
  Form,
  Group,
  Host,
  NavigationStack,
  Menu,
  Toolbar,
  ToolbarItem,
} from '@expo/ui/swift-ui'
import {
  font,
  frame,
  autocorrectionDisabled,
  textFieldStyle,
  controlSize,
  disabled,
  accessibilityLabel,
  labelStyle,
  interactiveDismissDisabled,
  navigationBarTitleDisplayMode,
  navigationTitle,
  presentationBackgroundInteraction,
  presentationDetents,
  presentationDragIndicator,
  scrollDismissesKeyboard,
  searchable,
  listSectionSpacing,
  tint,
} from '@expo/ui/swift-ui/modifiers'
import { useTheme } from '../theme'
import type { SheetProps } from './Sheet.types'

export { useNativeState as useSheetSearch } from '@expo/ui/swift-ui'
export type { SheetProps } from './Sheet.types'

/**
 * iOS: a SwiftUI sheet holding a navigation stack, so the title, the close button and the
 * confirming action are the system's own bar, and the content is a `Form`. At half height the map
 * behind stays live, as the system's own map sheets leave theirs. SwiftUI moves the form clear of
 * the keyboard itself.
 */
export function Sheet(props: SheetProps) {
  const theme = useTheme()
  const preview = usePreview()
  const { width, height } = useWindowDimensions()
  const inlineSearch = props.fullScreen && width > height && width >= 640 ? props.search : undefined
  const contentModifiers = [
    navigationTitle(props.title),
    navigationBarTitleDisplayMode('inline'),
    ...(props.search && !inlineSearch
      ? [
          searchable(props.search.value, {
            placement: 'navigationBarDrawer',
            prompt: props.search.prompt,
            onChange: props.search.onChange,
          }),
        ]
      : []),
  ]
  const content = (
    <NavigationStack>
      <Toolbar>
        {props.fullScreen ? (
          <VStack spacing={0} modifiers={contentModifiers}>
            {props.children}
          </VStack>
        ) : (
          <Form modifiers={[...contentModifiers, scrollDismissesKeyboard('interactively'), listSectionSpacing(10)]}>
            {props.children}
          </Form>
        )}
        <Toolbar.Content>
          {inlineSearch ? (
            <ToolbarItem placement="principal">
              <HStack spacing={16}>
                <Text modifiers={[font({ weight: 'semibold', size: 16 })]}>{props.title}</Text>
                <TextField
                  text={inlineSearch.value}
                  placeholder={inlineSearch.prompt}
                  onTextChange={inlineSearch.onChange}
                  modifiers={[
                    textFieldStyle('roundedBorder'),
                    autocorrectionDisabled(),
                    frame({ width: 224 }),
                    accessibilityLabel(inlineSearch.prompt),
                  ]}
                />
              </HStack>
            </ToolbarItem>
          ) : preview ? (
            <ToolbarItem placement="principal">
              <VStack spacing={0}>
                <Text modifiers={[font({ weight: 'semibold', size: 16 })]}>{props.title}</Text>
                <HStack spacing={4}>
                  <ProgressView modifiers={[controlSize('mini')]} />
                  <Text modifiers={[font({ size: 11 })]}>Updating preview</Text>
                </HStack>
              </VStack>
            </ToolbarItem>
          ) : null}
          <ToolbarItem placement="cancellationAction">
            {/* The system draws the close role as its own cross and names it for VoiceOver. */}
            <Button role="close" onPress={props.onClose} />
          </ToolbarItem>
          {props.menu ? (
            <ToolbarItem placement="topBarTrailing">
              <Menu
                label={props.menu.label}
                systemImage="ellipsis"
                modifiers={[labelStyle('iconOnly'), accessibilityLabel(props.menu.label)]}
              >
                {props.menu.items.map((item) => (
                  <Button
                    key={item.label}
                    label={item.label}
                    onPress={item.onPress}
                    modifiers={[disabled(!!item.disabled)]}
                  />
                ))}
              </Menu>
            </ToolbarItem>
          ) : props.action ? (
            <ToolbarItem placement="confirmationAction">
              <Button
                label={props.action.label}
                onPress={props.action.onPress}
                modifiers={[disabled(!!props.action.disabled)]}
              />
            </ToolbarItem>
          ) : null}
        </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  )
  if (props.fullScreen)
    return props.visible ? (
      <FullScreen onClose={props.onClose}>
        <Host style={{ flex: 1 }}>
          <Group modifiers={[tint(theme.tint)]}>{content}</Group>
        </Host>
      </FullScreen>
    ) : null
  return (
    <Host style={{ position: 'absolute' }} pointerEvents="none">
      <BottomSheet
        isPresented={props.visible}
        onIsPresentedChange={(presented) => {
          if (!presented) props.onClose()
        }}
      >
        <Group
          modifiers={[
            presentationDetents(props.full ? ['large'] : ['medium', 'large']),
            presentationDragIndicator('visible'),
            presentationBackgroundInteraction(
              props.full ? 'automatic' : { type: 'enabledUpThrough', detent: 'medium' },
            ),
            interactiveDismissDisabled(!!props.locked),
            // Pickers, links and the confirming action take the app's accent, as its map controls do.
            tint(theme.tint),
          ]}
        >
          {content}
        </Group>
      </BottomSheet>
    </Host>
  )
}
