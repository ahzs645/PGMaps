import Constants from 'expo-constants'
import { miniMapLink } from '@/lib/mapApps/miniMapDownload'

// A physical phone's localhost is the phone itself. Only trust the private
// IPv4 address supplied by the active Metro session, never a host in a link.
export function fieldMiniMapLink(raw: string) {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return miniMapLink(raw)
  const host = Constants.expoConfig?.hostUri?.split(':')[0]
  const lan = host && /^\d+(\.\d+){3}$/.test(host) && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host)
  return miniMapLink(raw, true, lan ? 'http://' + host + ':18986' : undefined)
}
