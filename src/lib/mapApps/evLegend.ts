/** Stations by the charging they offer. The commonest combination a driver looks for comes first. */
export const EV_LEVELS = [
  { label: 'DC fast and Level 2', color: '#732f98' },
  { label: 'DC fast', color: '#d46516' },
  { label: 'Level 2', color: '#06786b' },
  { label: 'Unspecified', color: '#87939f' },
]

/** The position in `EV_LEVELS` for a station's number of ports of each kind. */
export function evLevel(fast?: number | null, level2?: number | null) {
  if ((fast ?? 0) > 0) return (level2 ?? 0) > 0 ? 0 : 1
  return (level2 ?? 0) > 0 ? 2 : 3
}
