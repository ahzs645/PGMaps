import { Row, TextInput } from '@expo/ui'
import { defaultMinSize } from '@expo/ui/jetpack-compose/modifiers'
import { filterControlHeight, useTheme } from '../theme'
import type { FilterSearchProps } from './FilterSearch.types'

export function FilterSearch({ value, prompt, onChange, testID }: FilterSearchProps) {
  const theme = useTheme()
  return (
    <Row
      alignment="center"
      modifiers={[defaultMinSize({ minHeight: filterControlHeight })]}
      style={{ paddingHorizontal: 14, borderRadius: filterControlHeight / 2, backgroundColor: theme.card }}
    >
      <TextInput
        value={value}
        testID={testID}
        placeholder={prompt}
        accessibilityLabel={prompt}
        onChangeText={onChange}
        autoCorrect={false}
        returnKeyType="search"
        textStyle={{ fontSize: 14 }}
      />
    </Row>
  )
}
