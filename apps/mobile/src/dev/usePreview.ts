import { useSyncExternalStore } from 'react'
import { previewing, subscribePreview } from './preview'

const inactive = () => false
const noSubscription = () => () => {}
export function usePreview() {
  return useSyncExternalStore(__DEV__ ? subscribePreview : noSubscription, __DEV__ ? previewing : inactive)
}
