import { hasRide, type SkiId, type SkiMapId } from './skiDestinations'
import type { LibraryItemInput } from '@/lib/library/model'

/** The hosted map and Field use the same URL. The phone owns its header and back action. */
export const SKI_PATH = '/dev/ski-hills'
export type SkiTool = 'map' | 'plan' | 'ride' | 'conditions' | 'fall-line'
export type SkiSelection = { hill: SkiMapId; item?: string }
export type FieldSkiMessage =
  | ({ type: 'ski-selection' } & SkiSelection)
  | { type: 'ski-save-route'; hill: SkiId; route: LibraryItemInput }

export function skiMapPath({ hill, item }: SkiSelection, tool: SkiTool = 'map') {
  if (!hasRide(hill) && (tool === 'ride' || tool === 'plan' || tool === 'fall-line')) tool = 'map'
  const selection = item && tool !== 'plan' && tool !== 'conditions' ? '&item=' + encodeURIComponent(item) : ''
  const action =
    tool === 'conditions' ? '&conditions=1' : tool === 'plan' ? '&plan=1' : tool === 'map' ? '' : '&show=' + tool
  return SKI_PATH + '/?field=1&hill=' + hill + selection + action
}

/** A regular browser following a copied link should still have all site navigation. */
export function fieldMapHost(params: { get(key: string): string | null }) {
  if (params.get('field') !== '1') return
  const host = (globalThis as { ReactNativeWebView?: { postMessage(data: string): void } }).ReactNativeWebView
  if (typeof host?.postMessage === 'function') return host
}

export function postToField(host: NonNullable<ReturnType<typeof fieldMapHost>>, message: FieldSkiMessage) {
  host.postMessage(JSON.stringify(message))
}
