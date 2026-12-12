import { usePreview } from '../../dev/usePreview'
import {
  VStack,
  ProgressView,
  Text,
  HStack,
  BottomSheet,
  Button,
  Form,
  Group,
  Host,
  NavigationStack,
  Toolbar,
  ToolbarItem,
} from '@expo/ui/swift-ui'
import {
  font,
  controlSize,
  disabled,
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
          <NavigationStack>
            <Toolbar>
              <Form
                modifiers={[
                  navigationTitle(props.title),
                  navigationBarTitleDisplayMode('inline'),
                  scrollDismissesKeyboard('interactively'),
                  listSectionSpacing(10),
                  ...(props.search
                    ? [
                        searchable(props.search.value, {
                          placement: 'navigationBarDrawer',
                          prompt: props.search.prompt,
                          onChange: props.search.onChange,
                        }),
                      ]
                    : []),
                ]}
              >
                {props.children}
              </Form>
              <Toolbar.Content>
                {preview ? (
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
                {props.action ? (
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
        </Group>
      </BottomSheet>
    </Host>
  )
}
