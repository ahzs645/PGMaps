const GRID_CELL_DEGREES = 0.05

/**
 * Point records bucketed by a coarse lon/lat grid, so asking for the records near one
 * region does not walk every record in the dataset. Without it, scoring costs regions ×
 * records for each of a dozen datasets, which froze the page on large study areas.
 * `near` returns candidates only: callers still run their exact test on each one.
 */
export class PointGrid<T> {
  private readonly cells = new Map<string, T[]>()

  constructor(records: readonly T[], position: (record: T) => readonly [number, number]) {
    for (const record of records) {
      const [lng, lat] = position(record)
      const key = `${Math.floor(lng / GRID_CELL_DEGREES)}:${Math.floor(lat / GRID_CELL_DEGREES)}`
      const cell = this.cells.get(key)
      if (cell) cell.push(record)
      else this.cells.set(key, [record])
    }
  }

  near(bounds: readonly [number, number, number, number]): T[] {
    const [west, south, east, north] = bounds
    const minColumn = Math.floor(west / GRID_CELL_DEGREES)
    const maxColumn = Math.floor(east / GRID_CELL_DEGREES)
    const minRow = Math.floor(south / GRID_CELL_DEGREES)
    const maxRow = Math.floor(north / GRID_CELL_DEGREES)
    const found: T[] = []
    // A province-sized region spans more cells than exist, so walk whichever is shorter.
    if ((maxColumn - minColumn + 1) * (maxRow - minRow + 1) > this.cells.size) {
      for (const [key, cell] of this.cells) {
        const [column, row] = key.split(':').map(Number)
        if (column >= minColumn && column <= maxColumn && row >= minRow && row <= maxRow) found.push(...cell)
      }
      return found
    }
    for (let column = minColumn; column <= maxColumn; column += 1) {
      for (let row = minRow; row <= maxRow; row += 1) {
        const cell = this.cells.get(`${column}:${row}`)
        if (cell) found.push(...cell)
      }
    }
    return found
  }
}
