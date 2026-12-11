export const destinations = [
  { id: 'explore', title: 'Explore', ios: 'safari', android: 'explore' },
  { id: 'maps', title: 'Maps', ios: 'square.grid.2x2', android: 'grid_view' },
  { id: 'saved', title: 'Saved', ios: 'bookmark', android: 'bookmark' },
  { id: 'field', title: 'Field', ios: 'map', android: 'map' },
] as const
export type Tab = (typeof destinations)[number]['id']
export interface MapNavigationProps {
  selected: Tab
  onSelect(tab: Tab): void
}
