import { FilterSearch } from './FilterSearch'
import { SidePanel } from './SidePanel'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FullScreen } from './FullScreen'
import { usePreview } from '../../dev/usePreview'
import { Progress } from './Progress'
import { BottomSheet, Button, Column, FieldGroup, Row, Text, TextInput } from '@expo/ui'
import type { SheetProps } from './Sheet.types'
import { useEffect, useRef, useState } from 'react'
import {
  Host,
  DropdownMenu,
  DropdownMenuItem,
  IconButton,
  RNHostView,
  useMaterialColors,
} from '@expo/ui/jetpack-compose'
import { fillMaxWidth, semantics, weight } from '@expo/ui/jetpack-compose/modifiers'
import { RowIcon } from './RowIcon'
import { Form } from './Form'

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
 * for the keyboard. A drag down or a press outside calls `onClose` like the Close button: Compose's
 * sheet has no hold against it, so a screen with unsaved entries asks in `onClose`.
 */
export function Sheet(props: SheetProps) {
  const preview = usePreview()
  const colors = useMaterialColors()
  const wasVisible = useRef(false)
  useEffect(() => {
    if (wasVisible.current && !props.visible) props.onDismiss?.()
    wasVisible.current = props.visible
  }, [props.visible, props.onDismiss])
  const search = props.search ? (
    <TextInput
      value={props.search.value}
      onChangeText={props.search.onChange}
      placeholder={props.search.prompt}
      accessibilityLabel={props.search.prompt}
      autoCorrect={false}
    />
  ) : null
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
            <Text textStyle={{ fontSize: 22, fontWeight: '500' }} numberOfLines={1}>
              {props.title}
            </Text>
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
        {props.menu ? (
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
        <Host style={{ flex: 1 }}>{content}</Host>
      </SafeAreaView>
    )
  if (props.visible && props.sideWidth)
    return (
      <SidePanel width={props.sideWidth}>
        <Host style={{ flex: 1 }}>{content}</Host>
      </SidePanel>
    )
  if (props.ownsScroll)
    return props.visible ? (
      <FullScreen onClose={props.onClose}>
        <SafeAreaView style={{ flex: 1 }}>
          <Host style={{ flex: 1 }}>{content}</Host>
        </SafeAreaView>
      </FullScreen>
    ) : null
  return (
    <BottomSheet
      isPresented={props.visible}
      onDismiss={props.onClose}
      snapPoints={props.full ? ['full'] : ['half', 'full']}
      containerColor={props.containerColor}
      contentPadding={0}
    >
      {content}
    </BottomSheet>
  )
}
