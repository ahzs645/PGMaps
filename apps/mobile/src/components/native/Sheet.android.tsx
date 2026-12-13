import { SafeAreaView } from 'react-native-safe-area-context'
import { FullScreen } from './FullScreen'
import { usePreview } from '../../dev/usePreview'
import { Progress } from './Progress'
import { BottomSheet, Button, Column, FieldGroup, Row, Spacer, Text, TextInput } from '@expo/ui'
import type { SheetProps } from './Sheet.types'
import { useState } from 'react'
import { Host, DropdownMenu, DropdownMenuItem, IconButton, RNHostView } from '@expo/ui/jetpack-compose'
import { semantics } from '@expo/ui/jetpack-compose/modifiers'
import { RowIcon } from './RowIcon'

export { useNativeState as useSheetSearch } from '@expo/ui/jetpack-compose'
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
      <Row style={{ paddingLeft: 24, paddingRight: 12, paddingBottom: 8 }}>
        <Text textStyle={{ fontSize: 22, fontWeight: '500' }} numberOfLines={1}>
          {props.title}
        </Text>
        <Spacer />
        <Button variant="text" label="Close" onPress={props.onClose} />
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
      {props.fullScreen ? (
        <>
          {search ? <Column style={{ paddingHorizontal: 16 }}>{search}</Column> : null}
          {props.children}
        </>
      ) : (
        <FieldGroup>
          {search ? <FieldGroup.Section>{search}</FieldGroup.Section> : null}
          {props.children}
        </FieldGroup>
      )}
    </Column>
  )
  if (props.fullScreen)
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
      contentPadding={0}
    >
      {content}
    </BottomSheet>
  )
}
