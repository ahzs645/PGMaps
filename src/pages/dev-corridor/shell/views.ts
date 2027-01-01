/** Every Corridor view, by its `?view=`. The replay lives at the bare route. The page, its menus and titles read this list. */
export const corridorViews = [
  { id: 'replay', label: 'Corridor replay', title: 'Corridor watch' },
  { id: 'prince-george', label: 'Prince George', title: 'Prince George transmission line' },
  { id: 'mcbride', label: 'McBride', title: 'McBride transmission line' },
  { id: 'lidar', label: 'LiDAR spans', title: 'LiDAR spans' },
  { id: 'fire', label: 'Fire history', title: 'Fire history' },
  { id: 'city', label: 'Live city · Prince George', title: 'Live city · Prince George' },
  { id: 'diagram', label: 'Site diagram', title: 'Site diagram' },
  { id: 'mining', label: 'BC mining', title: 'BC mining' },
  { id: 'forests', label: 'BC forests', title: 'BC forests' },
  { id: 'energy', label: 'BC energy', title: 'BC energy' },
  { id: 'screening', label: 'Wind & solar screening', title: 'Wind & solar screening' },
  { id: 'tabletop', label: 'Tabletop models', title: 'Tabletop models' },
] as const

export type CorridorView = (typeof corridorViews)[number]['id']
export const corridorPath = '/dev/corridor'
/** A link from one view to another starts it fresh: none of the last view's own settings go along. */
export const corridorLink = (view: CorridorView) => (view === 'replay' ? corridorPath : `${corridorPath}?view=${view}`)
/** `null` for a view this page does not know. */
export const corridorView = (id: string | null) =>
  id === null ? corridorViews[0] : (corridorViews.find((view) => view.id === id && id !== 'replay') ?? null)
