import { ProgressView } from '@expo/ui/swift-ui'
export function Progress({ value }: { value?: number }) {
  return <ProgressView value={value} />
}
