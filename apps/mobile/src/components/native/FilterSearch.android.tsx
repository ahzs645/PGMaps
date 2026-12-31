import { Column, Row, TextInput } from '@expo/ui'
import { RNHostView } from '@expo/ui/jetpack-compose'
import { defaultMinSize, weight } from '@expo/ui/jetpack-compose/modifiers'
import { filterControlHeight, useTheme } from '../theme'
import type { FilterSearchProps } from './FilterSearch.types'
import { IconAction } from './IconAction.android'
import { RowIcon } from './RowIcon'

/** The field and its clear button, without a background of its own. */
export function SearchField({ value, prompt, onChange, testID, hasText, regular, autoFocus }: FilterSearchProps) {
  const theme = useTheme()
  return (
    <Row alignment="center" spacing={10}>
      <RNHostView matchContents>
        <RowIcon name={{ ios: 'magnifyingglass', android: 'search' }} />
      </RNHostView>
      <Column modifiers={[weight(1)]}>
        <TextInput
          value={value}
          testID={testID}
          placeholder={prompt}
          placeholderTextColor={theme.secondaryLabel}
          accessibilityLabel={prompt}
          onChangeText={onChange}
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          textStyle={regular ? undefined : { fontSize: 14 }}
        />
      </Column>
      {hasText ? (
        <IconAction
          name={{ ios: 'xmark.circle', android: 'cancel' }}
          label="Clear search"
          size={24}
          onPress={() => {
            value.set('')
            onChange('')
          }}
        />
      ) : null}
    </Row>
  )
}

export function FilterSearch(props: FilterSearchProps) {
  const theme = useTheme()
  return (
    <Row
      alignment="center"
      modifiers={[defaultMinSize({ minHeight: filterControlHeight })]}
      style={{ paddingHorizontal: 14, borderRadius: filterControlHeight / 2, backgroundColor: theme.card }}
    >
      <SearchField {...props} />
    </Row>
  )
}
