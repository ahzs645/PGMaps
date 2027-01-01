/** Public destinations only. Drawings, coordinates and field checks stay in the active planner. */
export const FORESTRY_PLANNERS = {
  road: { id: 'road-design', label: 'Road designer', href: '/dev/forestry/road-design' },
  blocks: { id: 'block-planning', label: 'Block planning', href: '/dev/forestry/block-planning' },
} as const
