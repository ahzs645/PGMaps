import type { Texture } from './document'
import { Materials } from './catalog'

// Generate seamless, deterministic tiles locally. The same tile is used by
// the vector basemap and the editor overlay, including in image exports.
export function textureTile(s: Texture, base: string) {
  const canvas = document.createElement('canvas')
  const w = (canvas.width = canvas.height = s.material ? 128 : 64)
  const c = canvas.getContext('2d')!
  const tint = s.auto
    ? parseInt(base.slice(1, 3), 16) * 0.3 +
        parseInt(base.slice(3, 5), 16) * 0.6 +
        parseInt(base.slice(5, 7), 16) * 0.1 >
      130
      ? '#152e3b'
      : '#ffffff'
    : s.tint
  const intensity = s.intensity / 100
  if (s.material) {
    const family = Object.entries(Materials).find(([, names]) => names.includes(s.material))?.[0]
    let seed = 1
    for (const l of s.material) seed = (seed * 31 + l.charCodeAt(0)) >>> 0
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const bands = 2 + Math.floor(random() * 8)
    const tau = (2 * Math.PI) / w
    const coarse = 1 + Math.floor(random() * 5)
    const phase = random() * 6
    for (let i = 0; i < w; i++)
      for (let j = 0; j < w; j++) {
        const x = i * tau,
          y = j * tau
        let v = random() - 0.5
        const wave = Math.sin(x * bands + phase + Math.sin(y * 2) * 1.8 + Math.cos(x * 3 + y * 2))
        switch (family) {
          case 'Wood':
            v += 0.6 * Math.sin(5 * wave + x * bands) + 0.35 * wave
            break
          case 'Fabric':
            v += 0.4 * (Math.sin(x * (16 + bands)) * Math.cos(y * (20 + bands))) + 0.28 * Math.cos(y * 32)
            break
          case 'Stone':
            v += 0.3 * wave + 0.36 * Math.sin(x * coarse + y * 3 + wave * 4)
            break
          case 'Plaster':
            v += 0.44 * Math.cos(wave * 2 + Math.sin(3 * y + phase))
            break
          case 'Ground':
            v += Math.round(random() * 2) * 0.32 - 0.3 + 0.3 * wave
            break
          case 'Art':
            v += 0.65 * Math.sin(y * bands + phase + 3 * wave)
            break
          case 'Metal':
            v = 0.4 * v + 0.7 * Math.cos(x * coarse) + 0.25 * Math.sin(y * 43)
            break
          case 'Tile':
            v = (i + Math.floor(j / 32) * 16) % 32 < 2 || j % 32 < 2 ? 1 : v * 0.6 + 0.17 * wave
            break
          default:
            v = 0.8 * v + 0.18 * wave + 0.13 * Math.sin(y * bands + phase)
        }
        c.fillStyle = v > 0 ? tint : '#fff'
        c.globalAlpha = Math.min(0.84, Math.abs(v) * intensity)
        c.fillRect(i, j, 1, 1)
      }
  }
  const p = s.pattern
  if (!p) return canvas
  c.scale(w / 24, w / 24)
  c.strokeStyle = c.fillStyle = tint
  c.globalAlpha = intensity
  c.lineWidth = s.thickness * (p.includes('Fine') ? 0.52 : 1)
  const line = (d: string, fill = false) => {
    const path = new Path2D(d)
    if (fill) c.fill(path)
    else c.stroke(path)
  }
  const paths: Record<string, string> = {
    Crosses: 'M6 6l12 12M18 6 6 18',
    Stitches: 'M0 6h14m-4 12h14',
    'Plus matrix': 'M12 4v16M4 12h16',
    Grid: 'M0 12h24M12 0v24',
    'Fine grid': 'M0 6h24M0 18h24M6 0v24M18 0v24',
    Crosshatch: 'M0 0l24 24M0 24 24 0',
    Quilt: 'M0 0L24 24V0L0 24Z',
    'Pencil weave': 'M0 3h24M0 6h24M9 0v24M12 0v24M0 18h24',
    Hexagons: 'M12 1 22 6V18L12 23 2 18V6Z',
    Diamonds: 'M12 1 23 12 12 23 1 12Z',
    Triangles: 'M12 2 23 22H1Z',
    Bricks: 'M0 0H24M0 12H24M0 0V12M12 12V24',
    Herringbone: 'M0 0l12 12L24 0M0 12l12 12 12-12M12 0v24',
    Basketweave: 'M0 3h12m-12 4h12m-12 4h12M15 0v12m4-12v12m4-12v12M3 12v12m4-12v12m4-12v12M12 15h12m-12 4h12m-12 4h12',
    Scales: 'M0 0a12 12 0 0 0 24 0M-12 12a12 12 0 0 0 24 0a12 12 0 0 0 24 0',
    Seigaiha: 'M0 12a12 12 0 0 1 24 0M4 12a8 8 0 0 1 16 0M8 12a4 4 0 0 1 8 0M-12 24a12 12 0 0 1 24 0a12 12 0 0 1 24 0',
    Cracks: 'M0 4l10 5 5 12 9-17M10 9 15 0M15 21v3',
    Diagonal: 'M0 24 24 0',
    'Fine diagonal': 'M-12 24 12 0M0 24 24 0M12 24 36 0',
    Horizontal: 'M0 12H24',
    Vertical: 'M12 0V24',
    Chevron: 'M0 18 12 6 24 18',
    Steps: 'M0 0h12v12h12v12',
    Twill: 'M0 24 24 0M-6 24 18 0M18 24 42 0',
    Dashes: 'M2 6h9m2 12h9',
    Sketch: 'M0 5 14 7 24 5M0 11 16 9 24 11M4 18l15 1',
    Hachures: 'M2 16 6 2M7 20 11 6M14 18l5-15M18 23l5-15',
    Waves: 'M0 12Q6 2 12 12T24 12',
    Ripples: 'M0 8Q6 1 12 8T24 8M0 14Q6 7 12 14T24 14',
    Currents: 'M0 4Q9 1 12 5T24 4M0 15Q6 8 12 15T24 15M0 19Q6 13 12 19T24 19',
    Contours: 'M0 3C23 1 3 22 24 3M0 8C23 6 3 27 24 8M0 13C23 11 3 32 24 13',
    Dunes: 'M0 15Q18 -4 24 15M0 21Q18 2 24 21',
    Strata: 'M0 4l14 2 10-2M0 9l10 1 14-1M0 18l6-2 18 2',
  }
  const name = p.replace('Solid ', '').replace(/^./, (l) => l.toUpperCase())
  if (paths[name]) line(paths[name], p.startsWith('Solid'))
  else if (p === 'Checkerboard') {
    c.fillRect(0, 0, 12, 12)
    c.fillRect(12, 12, 12, 12)
  } else if (p === 'Pixel grid' || p === 'Rounded pixels') {
    c.beginPath()
    c.roundRect(3, 3, 18, 18, p === 'Pixel grid' ? 0 : 4)
    c.fill()
  } else if (['Sand', 'Stipple', 'Flecks'].includes(p)) {
    for (let i = 0; i < (p === 'Sand' ? 45 : 14); i++)
      c.fillRect((i * 5) % 24, (i * i * 3 + i * 5) % 23, s.thickness * (p === 'Flecks' ? 3 : 1), s.thickness)
  } else {
    const n = p === 'Dots' || p === 'Rings' ? 1 : p === 'Fine dots' ? 4 : 2
    for (let j = 0; j < n; j++)
      for (let k = 0; k < n; k++) {
        c.beginPath()
        c.arc(
          ((j + 0.5) * 24) / n,
          ((k + 0.5) * 24) / n,
          (p === 'Rings' ? 7 : p === 'Halftone' ? 2 + j + k : 4 / n) * s.thickness,
          0,
          2 * Math.PI,
        )
        if (p === 'Rings') c.stroke()
        else c.fill()
      }
  }
  return canvas
}
export function brush(name: string) {
  return (
    {
      'Dry Ink': [0.5, 0.3, 2, 0.4],
      'Architectural Pen': [5, 0.5],
      'Fountain Pen': [8, 0.35, 1, 0.4],
      Woodcut: [3, 0.6, 0.8, 0.5],
      'Graphite Pencil': [0.3, 0.35],
      Charcoal: [1, 0.2, 0.2, 0.5],
      'Wax Crayon': [0.2, 0.5, 0.8, 0.4],
      Chalk: [0.55, 0.7],
      'Dry Brush': [2, 0.7, 0.3, 0.6],
      'Felt-Tip Marker': [5, 0.3],
    } as Record<string, number[]>
  )[name]
}
