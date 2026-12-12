import { Component, type ReactNode } from 'react'
import { View, Text } from 'react-native'
import { ActionButton } from '../../components/MapChrome'
import { useTheme } from '../../components/theme'
import { record } from './log'

function Recovery({ retry }: { retry: () => void }) {
  const theme = useTheme()
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
      <Text style={{ color: theme.label }}>
        PGMaps couldn’t display this screen. Reopen your last save to continue. Unsaved edits may be lost.
      </Text>
      <ActionButton symbol="retry" label="Reopen library" onPress={retry} />
    </View>
  )
}

export class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    record('render')
  }
  render() {
    return this.state.failed ? <Recovery retry={() => this.setState({ failed: false })} /> : this.props.children
  }
}
