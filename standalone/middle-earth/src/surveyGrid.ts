// The survey indexes random choices by family, column and row. A sequential
// generator would change the entire field when a pan culled a single cell.
export function gridHash(x: number, y: number, seed: number) {
  const a = Math.imul(0x9e3779b1, x + 0x7f4a7c15)
  const b = Math.imul(0x85ebca6b, y + 0x1b873593)
  const c = Math.imul(0xc2b2ae35, seed)
  const bits = a ^ b ^ c
  const mixed = Math.imul(0x2c1b3c6d, bits ^ (bits >>> 15))
  return (mixed ^ (mixed >>> 12)) >>> 0
}

export function sample(family: number, col: number, row: number) {
  const bits = Math.imul(0x297a2d39, gridHash(family, col, row + 0x27d4eb2f))
  return (bits ^ (bits >>> 15)) >>> 0
}
