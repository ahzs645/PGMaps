/**
 * `@expo/ui`'s Android `Picker` (58.2.0, `src/universal/Picker/Picker.android.tsx`, MIT), with the
 * anchor field drawn as part of its row. Metro serves this file in place of that one on Android
 * (`metro.config.js`), so every `Picker` from `@expo/ui` is drawn by it; iOS keeps the original.
 *
 * The original's `TextField` keeps Material's default width (280 dp), takes no modifiers and is filled,
 * so in a form each picker was a shorter grey box inside its row's card. Here it fills the row, has no
 * fill or underline of its own, as a `TextInput` row has none, and shows the dropdown arrow. Recheck
 * this copy against the original when `@expo/ui` is upgraded.
 *
 * In a section row, which pads its content (`InsetRowContext`), the anchor is the choice as plain
 * text and the arrow, as a `TextInput` there is plain text: a text field would pad itself a second
 * time and stand its text 16 dp in from the label above it.
 */
import {
  Children,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { PickerItemProps, PickerItemValue, PickerProps } from '@expo/ui'
import {
  ExposedDropdownMenu,
  ExposedDropdownMenuBox,
  Icon,
  Row,
  SelectableDropdownMenuItem,
  Text,
  TextField,
  useMaterialColors,
  type SelectableDropdownMenuItemColors,
  type TextFieldColors,
  type TextFieldRef,
} from '@expo/ui/jetpack-compose'
import {
  alpha,
  fillMaxWidth,
  menuAnchor,
  onVisibilityChanged,
  semantics,
  weight,
} from '@expo/ui/jetpack-compose/modifiers'
import { InsetRowContext } from './sectionRow'

// eslint-disable-next-line @typescript-eslint/no-require-imports -- @expo/ui's own icons, which its exports do not name (metro.config.js).
const CHECK_ICON = require('pgmaps-expo-ui-assets/check.xml')
// eslint-disable-next-line @typescript-eslint/no-require-imports -- as above.
const ARROW_ICON = require('pgmaps-expo-ui-assets/keyboard_arrow_down.xml')

// The row's card is the field's surface.
const FIELD_COLORS: TextFieldColors = {
  focusedContainerColor: 'transparent',
  unfocusedContainerColor: 'transparent',
  disabledContainerColor: 'transparent',
  focusedIndicatorColor: 'transparent',
  unfocusedIndicatorColor: 'transparent',
  disabledIndicatorColor: 'transparent',
}

// Compose's `MenuDefaults.LeadingIconSize`.
const MENU_ITEM_ICON_SIZE = 20

// `SelectableDropdownMenuItem` fills an unselected item with its own container color, which is
// not the color of `ExposedDropdownMenu`. A transparent container keeps the menu's color. A selected
// one is Material's tertiary container, a pink used nowhere else here: take the segmented control's.
const itemColors = (colors: ReturnType<typeof useMaterialColors>): SelectableDropdownMenuItemColors => ({
  containerColor: 'transparent',
  selectedContainerColor: colors.secondaryContainer,
  selectedTextColor: colors.onSecondaryContainer,
  selectedLeadingIconColor: colors.onSecondaryContainer,
})

// Each child is a `<Picker.Item>`. The marker component is private to `@expo/ui`, so it is known by
// its props rather than by identity.
function items<T extends PickerItemValue>(children: ReactNode) {
  return Children.toArray(children)
    .filter(
      (child): child is ReactElement<PickerItemProps<T>> =>
        isValidElement(child) && typeof child.props === 'object' && child.props !== null && 'value' in child.props,
    )
    .map((child) => ({ label: child.props.label, value: child.props.value }))
}

export function Picker<T extends PickerItemValue>({
  selectedValue,
  onValueChange,
  enabled = true,
  accessibilityLabel,
  children,
}: PickerProps<T>) {
  const options = items<T>(children)
  const [expanded, setExpanded] = useState(false)
  const [isVisible, setIsVisible] = useState(false)
  const textFieldRef = useRef<TextFieldRef>(null)
  const inset = useContext(InsetRowContext)
  const colors = useMaterialColors()

  const selectedLabel = options.find((item) => item.value === selectedValue)?.label ?? ''
  // The anchor `TextField` is uncontrolled: push the current label once the view is on screen. The
  // field can report itself visible before its `setText` is bound, which rejects the call and
  // leaves it blank, so try again over the next few frames.
  useEffect(() => {
    if (inset || !isVisible) return
    let frame = 0
    const push = (tries: number) => {
      textFieldRef.current?.setText(selectedLabel).catch(() => {
        if (tries) frame = requestAnimationFrame(() => push(tries - 1))
      })
    }
    push(5)
    return () => cancelAnimationFrame(frame)
  }, [selectedLabel, isVisible, inset])

  return (
    <ExposedDropdownMenuBox expanded={expanded} onExpandedChange={enabled ? setExpanded : undefined}>
      {inset ? (
        <Row
          verticalAlignment="center"
          modifiers={[
            menuAnchor('primaryNotEditable', enabled),
            fillMaxWidth(),
            ...(enabled ? [] : [alpha(0.38)]),
            ...(accessibilityLabel !== undefined ? [semantics({ contentDescription: accessibilityLabel })] : []),
          ]}
        >
          <Text color={colors.onSurface} modifiers={[weight(1)]}>
            {selectedLabel}
          </Text>
          <Icon source={ARROW_ICON} size={24} tint={colors.onSurfaceVariant} />
        </Row>
      ) : (
        <TextField
          ref={textFieldRef}
          readOnly
          enabled={enabled}
          colors={FIELD_COLORS}
          modifiers={[
            menuAnchor(),
            fillMaxWidth(),
            onVisibilityChanged((visible) => setIsVisible(visible)),
            ...(accessibilityLabel !== undefined ? [semantics({ contentDescription: accessibilityLabel })] : []),
          ]}
        >
          <TextField.TrailingIcon>
            <Icon source={ARROW_ICON} size={24} />
          </TextField.TrailingIcon>
        </TextField>
      )}
      <ExposedDropdownMenu expanded={expanded} onDismissRequest={() => setExpanded(false)}>
        {options.map((item) => (
          <SelectableDropdownMenuItem
            key={String(item.value)}
            selected={item.value === selectedValue}
            colors={itemColors(colors)}
            onClick={
              enabled
                ? () => {
                    onValueChange(item.value)
                    setExpanded(false)
                  }
                : undefined
            }
          >
            <SelectableDropdownMenuItem.Text>
              <Text>{item.label}</Text>
            </SelectableDropdownMenuItem.Text>
            <SelectableDropdownMenuItem.SelectedLeadingIcon>
              <Icon source={CHECK_ICON} size={MENU_ITEM_ICON_SIZE} />
            </SelectableDropdownMenuItem.SelectedLeadingIcon>
          </SelectableDropdownMenuItem>
        ))}
      </ExposedDropdownMenu>
    </ExposedDropdownMenuBox>
  )
}
