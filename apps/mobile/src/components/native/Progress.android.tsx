import { LinearProgressIndicator } from '@expo/ui/jetpack-compose'
import { fillMaxWidth } from '@expo/ui/jetpack-compose/modifiers'
export function Progress({ value }: { value?: number }) {
  return <LinearProgressIndicator progress={value} modifiers={[fillMaxWidth()]} />
}
