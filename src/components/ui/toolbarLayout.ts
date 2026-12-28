/** Lower numbers fold first. Omit an order to keep the caption or keep the action on the bar. */
export interface ToolbarPriority {
  id: string
  iconOrder?: number
  menuOrder?: number
}

export type ToolbarLayout = Record<string, 'icon' | 'menu'>

/** Always start with the full labels so widening a pane reverses the same decisions. */
export function toolbarLayout(
  actions: readonly ToolbarPriority[],
  widths: readonly number[],
  available: number,
  square: number,
  gap: number,
): ToolbarLayout {
  const layout: ToolbarLayout = {}
  const steps = actions.flatMap(({ iconOrder, menuOrder }, index) => [
    ...(iconOrder == null ? [] : [{ index, order: iconOrder, mode: 'icon' as const }]),
    ...(menuOrder == null ? [] : [{ index, order: menuOrder, mode: 'menu' as const }]),
  ])
  let width = widths.reduce((sum, w) => sum + w, 0) + Math.max(0, actions.length - 1) * gap
  let hasMenu = false
  for (const { index, mode } of steps.sort((a, b) => a.order - b.order)) {
    if (width <= available) break
    const { id } = actions[index]
    if (layout[id] === 'menu') continue
    const previous = layout[id] === 'icon' ? square : widths[index]
    if (mode === 'menu') {
      // The first action pays for the More trigger and its gap.
      width -= hasMenu ? previous + gap : previous - square
      hasMenu = true
    } else {
      width -= previous - square
    }
    layout[id] = mode
  }
  return layout
}
