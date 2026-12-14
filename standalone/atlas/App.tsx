import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'react-native'
import Atlas from './src/PrinceGeorge'
export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={{ flex: 1, backgroundColor: '#0b1016' }}>
        <Atlas />
      </SafeAreaView>
    </SafeAreaProvider>
  )
}
