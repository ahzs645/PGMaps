export const destinations = [
  { id: 'explore', title: 'Explore', ios: 'safari', android: 'explore' },
  { id: 'maps', title: 'Maps', ios: 'square.grid.2x2', android: 'grid_view' },
  { id: 'saved', title: 'Saved', ios: 'bookmark', android: 'bookmark' },
  { id: 'field', title: 'Field', ios: 'map', android: 'map' },
] as const
export type Tab = (typeof destinations)[number]['id']
export function nativeTab(value: string) {
  return destinations.find((item) => item.id === value)?.id
}
// The map and native lists report activity. Only the bar subscribes to its
// size, so a scroll gesture never renders the workspace or its hidden pages.
export function createTabActivity() {
  let compact = false
  const listeners = new Set<() => void>()
  function set(value: boolean) {
    if (value === compact) return
    compact = value
    for (const notify of listeners) notify()
  }
  return {
    compact: () => set(true),
    expand: () => set(false),
    snapshot: () => compact,
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
      }
    },
  }
}
export interface MapNavigationProps {
  children: import('react').ReactElement
  mapDark?: boolean
  pages: Record<'maps' | 'saved', import('react').ReactElement>
  visible: boolean
  onHeight(height: number): void
  activity: ReturnType<typeof createTabActivity>
  selected: Tab
  onSelect(tab: Tab): void
}
