import { FilterSearch, SearchField } from './FilterSearch.android'
import { SidePanel } from './SidePanel'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FullScreen } from './FullScreen'
import { usePreview } from '../../dev/usePreview'
import { Progress } from './Progress'
import { Button, Column, FieldGroup, Row, Text } from '@expo/ui'
import type { SheetProps } from './Sheet.types'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, useWindowDimensions } from 'react-native'
import {
  BackHandler,
  Host,
  DropdownMenu,
  DropdownMenuItem,
  IconButton,
  ModalBottomSheet,
  RNHostView,
  Text as ComposeText,
  useMaterialColors,
  type ModalBottomSheetRef,
} from '@expo/ui/jetpack-compose'
import { fillMaxHeight, fillMaxWidth, semantics, weight } from '@expo/ui/jetpack-compose/modifiers'
import { IconAction } from './IconAction.android'
import { ROW_ICONS, RowIcon } from './RowIcon'
import { Form } from './Form'
import { useHostTheme } from './hostTheme.android'

export { useNativeState as useSheetSearch } from '@expo/ui/jetpack-compose'
export const tableUsesSheet = false
export const supportsPeek = false
export type { SheetProps } from './Sheet.types'

function SheetMenu({ label, items }: NonNullable<SheetProps['menu']>) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
      <DropdownMenu.Trigger>
        <IconButton onClick={() => setOpen(true)} modifiers={[semantics({ contentDescription: label })]}>
          <RNHostView matchContents>
            <RowIcon name={{ ios: 'ellipsis', android: 'more_vert' }} />
          </RNHostView>
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Items>
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            enabled={!item.disabled}
            onClick={() => {
              setOpen(false)
              item.onPress()
            }}
          >
            <DropdownMenuItem.Text>
              <Text>{item.label}</Text>
            </DropdownMenuItem.Text>
          </DropdownMenuItem>
        ))}
      </DropdownMenu.Items>
    </DropdownMenu>
  )
}

/**
 * Android: a Material 3 modal bottom sheet (`@expo/ui`'s shared layer over Jetpack Compose) with a
 * title row holding the confirming action and Close, over a grouped list. Compose resizes the sheet
 * for the keyboard. A drag down or a press outside calls `onClose` like the Close button, unless the
 * sheet is `locked`.
 */
export function Sheet(props: SheetProps) {
  const preview = usePreview()
  const host = useHostTheme()
  const colors = useMaterialColors({ colorScheme: host.colorScheme })
  const wasVisible = useRef(false)
  useEffect(() => {
    if (wasVisible.current && !props.visible) props.onDismiss?.()
    wasVisible.current = props.visible
  }, [props.visible, props.onDismiss])
  // Material's sheet rests at half the window or full height, and does not report its position.
  const { height } = useWindowDimensions()
  const rests = props.visible && !props.full && !props.page && !props.sideWidth && !props.ownsScroll
  useEffect(() => {
    if (rests) props.onRest?.(height / 2)
  }, [rests, height, props.onRest])
  // Opened with its own button, the field takes the focus and the keyboard, as on iOS.
  const search = props.search ? <SearchField {...props.search} regular autoFocus={!!props.onSearch} /> : null
  const content = (
    <Column>
      {/* Full width, so the title takes the free space and the actions sit at the row's end. */}
      <Row
        alignment="center"
        style={{ paddingLeft: 24, paddingRight: 12, paddingBottom: 8 }}
        modifiers={[fillMaxWidth()]}
      >
        {props.page === 'subpage' ? (
          <IconButton
            onClick={props.onClose}
            modifiers={[semantics({ contentDescription: 'Back to ' + props.backTitle })]}
          >
            <RNHostView matchContents>
              <RowIcon name={{ ios: 'chevron.backward', android: 'arrow_back' }} />
            </RNHostView>
          </IconButton>
        ) : null}
        <Column modifiers={[weight(1)]}>
          {props.titleContent ?? (
            // A project's name is often long: two smaller lines, as on iOS.
            <ComposeText
              style={{ fontSize: props.reader ? 17 : 22, fontWeight: props.reader ? '600' : '500' }}
              maxLines={props.reader ? 2 : 1}
              overflow="ellipsis"
            >
              {props.title}
            </ComposeText>
          )}
        </Column>
        {!props.page ? <Button variant="text" label="Close" onPress={props.onClose} /> : null}
        {props.onSearch ? (
          <IconButton
            onClick={props.onSearch}
            modifiers={[semantics({ contentDescription: props.search ? 'Close search' : 'Search maps' })]}
          >
            <RNHostView matchContents>
              <RowIcon name={{ ios: 'magnifyingglass', android: props.search ? 'close' : 'search' }} />
            </RNHostView>
          </IconButton>
        ) : null}
        {props.addAction ? (
          <IconButton
            onClick={props.addAction.onPress}
            modifiers={[semantics({ contentDescription: props.addAction.label })]}
          >
            <RNHostView matchContents>
              <RowIcon name={{ ios: 'plus', android: 'add' }} />
            </RNHostView>
          </IconButton>
        ) : null}
        {props.reader && props.onShare ? (
          <IconAction name={ROW_ICONS.share} label="Share project" onPress={props.onShare} />
        ) : props.menu ? (
          <SheetMenu {...props.menu} />
        ) : props.action ? (
          <Button
            variant="filled"
            label={props.action.label}
            onPress={props.action.onPress}
            disabled={props.action.disabled}
          />
        ) : null}
      </Row>
      {preview ? (
        <Column>
          <Text>Updating preview…</Text>
          <Progress />
        </Column>
      ) : null}
      {props.ownsScroll ? (
        <>
          {props.search ? (
            <Row alignment="center" spacing={8} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
              <Column modifiers={[weight(1)]}>
                <FilterSearch {...props.search} />
              </Column>
              {props.searchAccessory}
            </Row>
          ) : null}
          {props.children}
        </>
      ) : (
        <Form>
          {search ? <FieldGroup.Section>{search}</FieldGroup.Section> : null}
          {props.children}
        </Form>
      )}
    </Column>
  )
  // One surface for the title and the list, which has no background of its own (Form.android.tsx).
  if (props.visible && props.page)
    return (
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={{ flex: 1, paddingHorizontal: 12, backgroundColor: colors.surface }}
        onTouchMove={props.onPageScroll}
      >
        <Host {...host} style={{ flex: 1 }}>
          {content}
        </Host>
      </SafeAreaView>
    )
  if (props.visible && props.sideWidth)
    return (
      <SidePanel width={props.sideWidth}>
        <Host {...host} style={{ flex: 1 }}>
          {content}
        </Host>
      </SidePanel>
    )
  if (props.ownsScroll)
    return props.visible ? (
      <FullScreen onClose={props.onClose}>
        <SafeAreaView style={{ flex: 1 }}>
          <Host {...host} style={{ flex: 1 }}>
            {content}
          </Host>
        </SafeAreaView>
      </FullScreen>
    ) : null
  return (
    <ModalSheet
      visible={props.visible}
      full={props.full}
      locked={props.locked}
      onClose={props.onClose}
      containerColor={props.containerColor}
      // The map above is part of what is read: a scrim would change the colours its legend explains.
      scrimColor={props.reader || props.onRest ? 'transparent' : undefined}
    >
      {content}
    </ModalSheet>
  )
}

/**
 * `@expo/ui`'s `BottomSheet` over the same Compose sheet, but in a host that has the app's appearance and
 * accent (`hostTheme.android.ts`), and presented again when closing it leads to another panel.
 */
function ModalSheet({
  visible,
  full,
  locked,
  onClose,
  containerColor,
  scrimColor,
  children,
}: Pick<SheetProps, 'visible' | 'full' | 'locked' | 'onClose' | 'containerColor' | 'children'> & {
  scrimColor?: string
}) {
  const host = useHostTheme()
  const sheet = useRef<ModalBottomSheetRef>(null)
  const [mounted, mount] = useState(visible)
  useEffect(() => {
    if (visible) {
      mount(true)
      return
    }
    let current = true
    const unmount = () => {
      if (current) mount(false)
    }
    // Rejected when the view went away with its screen before the sheet had slid down.
    void sheet.current?.hide().then(unmount, unmount)
    return () => {
      current = false
    }
  }, [visible])
  // Compose hides its sheet before it reports a drag, a press outside or Back. When `onClose` keeps
  // the sheet (it returns to an earlier panel, or asks about unsaved entries), present it again:
  // otherwise it stays hidden, and its window takes the next touch.
  const [dismissals, dismissed] = useState(0)
  const [presentation, present] = useState(0)
  const wanted = useRef(visible)
  wanted.current = visible
  useEffect(() => {
    if (dismissals && wanted.current) present(dismissals)
  }, [dismissals])
  if (!mounted) return null
  return (
    <Host {...host} style={StyleSheet.absoluteFill} pointerEvents="none">
      <ModalBottomSheet
        key={presentation}
        ref={sheet}
        onDismissRequest={() => {
          onClose()
          dismissed((n) => n + 1)
        }}
        skipPartiallyExpanded={full}
        containerColor={containerColor}
        scrimColor={scrimColor}
        // With something to lose the sheet stays put: only Close and Back ask, over the sheet. An alert
        // asked for once the sheet had gone down was under it when it came back.
        sheetGesturesEnabled={!locked}
        properties={{ shouldDismissOnBackPress: !locked, shouldDismissOnClickOutside: !locked }}
      >
        <BackHandler enabled={!!locked} onBack={onClose} />
        <Column modifiers={[fillMaxHeight()]}>{children}</Column>
      </ModalBottomSheet>
    </Host>
  )
}
