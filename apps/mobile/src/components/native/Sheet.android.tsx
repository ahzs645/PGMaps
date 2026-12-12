import { usePreview } from '../../dev/usePreview'
import { Progress } from './Progress'
import { BottomSheet, Button, Column, FieldGroup, Row, Spacer, Text, TextInput } from '@expo/ui'
import type { SheetProps } from './Sheet.types'

export { useNativeState as useSheetSearch } from '@expo/ui/jetpack-compose'
export type { SheetProps } from './Sheet.types'

/**
 * Android: a Material 3 modal bottom sheet (`@expo/ui`'s shared layer over Jetpack Compose) with a
 * title row holding the confirming action and Close, over a grouped list. Compose resizes the sheet
 * for the keyboard. A drag down or a press outside calls `onClose` like the Close button: Compose's
 * sheet has no hold against it, so a screen with unsaved entries asks in `onClose`.
 */
export function Sheet(props: SheetProps) {
  const preview = usePreview()
  return (
    <BottomSheet
      isPresented={props.visible}
      onDismiss={props.onClose}
      snapPoints={props.full ? ['full'] : ['half', 'full']}
      contentPadding={0}
    >
      <Column>
        <Row style={{ paddingLeft: 24, paddingRight: 12, paddingBottom: 8 }}>
          <Text textStyle={{ fontSize: 22, fontWeight: '500' }} numberOfLines={1}>
            {props.title}
          </Text>
          <Spacer />
          <Button variant="text" label="Close" onPress={props.onClose} />
          {props.action ? (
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
        <FieldGroup>
          {props.search ? (
            <FieldGroup.Section>
              <TextInput
                value={props.search.value}
                onChangeText={props.search.onChange}
                placeholder={props.search.prompt}
                accessibilityLabel={props.search.prompt}
                autoCorrect={false}
              />
            </FieldGroup.Section>
          ) : null}
          {props.children}
        </FieldGroup>
      </Column>
    </BottomSheet>
  )
}
