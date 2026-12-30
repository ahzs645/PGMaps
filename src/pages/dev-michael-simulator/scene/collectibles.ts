import type { Item } from '../core/jobs'
import { Shapes, halfPi, tau, type Point } from './shapes'

const steel = 0xa4b0b6,
  edge = 0xe8edef,
  rim = 0xface25,
  shaded = 0x49515a,
  black = 0x232423
/** The six roadside finds, enlarged just enough to read from the seat. */
export function collectible(item: Item) {
  const g = new Shapes()
  switch (item) {
    case 'alloy': {
      g.block(steel, [-0.06, 0.105, 0], [0.72, 0.045, 0.28], [0, 0, 0.17])
      g.block(edge, [-0.055, 0.127, 0.123], [0.72, 0.037, 0.025], [0, 0, 0.17])
      g.block(edge, [0.36, 0.274, 0], [0.24, 0.044, 0.28], [0, 0, 1.01])
      for (let i = -2; i <= 2; i++) g.disc(shaded, [i * 0.115, 0.154 + i * 0.019, -0.044], 0.025, 0.03)
      break
    }
    case 'wheel': {
      const at: Point = [0, 0.282, 0]
      g.ring(black, at, 0.214, 0.082)
      for (let j = 0; j < 16; j++) {
        const a = (j * tau) / 16
        g.block(0x303231, [0.29 * Math.sin(a), 0.282 + 0.29 * Math.cos(a), 0], [0.06, 0.035, 0.159], [0, 0.15, -a])
      }
      g.disc(rim, at, 0.155, 0.131, [halfPi, 0, 0])
      g.ring(0xecad12, [0, 0.282, 0.084], 0.14, 0.018)
      g.disc(shaded, [0, 0.282, 0.089], 0.069, 0.065, [halfPi, 0, 0])
      g.disc(steel, [0, 0.282, 0.129], 0.044, 0.017, [halfPi, 0, 0])
      break
    }
    case 'bolt': {
      g.rod(shaded, [-0.22, 0.091, 0], [0.237, 0.091, 0], 0.061)
      for (let i = 0; i < 11; i++) g.ring(steel, [-0.184 + i * 0.024, 0.091, 0], 0.067, 0.008, [0, halfPi, 0.1])
      g.ring(edge, [0.135, 0.091, 0], 0.087, 0.015, [0, halfPi, 0])
      for (let j = 0; j < 3; j++) g.block(steel, [0.235, 0.106, 0], [0.14, 0.216, 0.123], [(j * Math.PI) / 3, 0, 0])
      break
    }
    case 'axe': {
      g.rod(0xb96a2d, [-0.49, 0.052, 0.07], [0.326, 0.136, 0], 0.046)
      g.rod(0x4a3729, [-0.52, 0.049, 0.071], [-0.329, 0.065, 0.054], 0.05)
      g.soft(0x484a50, [0.312, 0.127, 0], [0.177, 0.16, 0.256], 0.025, [0, 0, 0.21])
      g.block(0xc94820, [0.241, 0.116, 0.015], [0.095, 0.127, 0.27], [0, 0, 0.21])
      g.block(edge, [0.439, 0.135, 0], [0.126, 0.061, 0.336], [0, 0, -0.19])
      break
    }
    case 'spring': {
      g.disc(0x21a3ba, [0, 0.205, 0], 0.129, 0.41)
      g.disc(edge, [0, 0.23, 0], 0.134, 0.11)
      for (const y of [0.048, 0.414]) g.disc(0x193a46, [0, y, 0], 0.153, 0.077)
      g.disc(0x4ab5c3, [0, 0.49, 0], 0.054, 0.11)
      g.ring(0x162933, [0.16, 0.261, 0], 0.181, 0.021, [0, 0, 0], [1, 1.23, 1])
      break
    }
    case 'disc': {
      const at: Point = [0, 0.233, 0]
      for (const z of [-0.044, 0.044]) g.ring(steel, [0, 0.233, z], 0.222, 0.033)
      g.ring(shaded, at, 0.195, 0.043)
      g.ring(edge, at, 0.062, 0.031)
      for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5
        g.block(steel, [Math.sin(a) * 0.127, 0.233 + Math.cos(a) * 0.127, 0], [0.037, 0.136, 0.057], [0, 0, -a])
      }
      break
    }
    default:
      throw Error('Missing roadside model for ' + item)
  }
  return g
}
