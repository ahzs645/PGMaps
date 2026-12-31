import { resolved } from '../materials'
import type { CanvasTexture, MeshLambertMaterial } from 'three'
import type { XY } from '../../city/sceneData'
import { boundary } from '../site'
import { degrees } from '../sun'
import { symbolPaths } from '../symbolPaths'
import { scaledDrawing } from '../items'
import { buildingInk, treePopulation } from './siteMesh'
import type { DiagramScene } from './scene'
import type { Projector } from './sky'

/** A plan for devices without WebGL2. Show footprints, top-down symbols and projected solar displacement. */
export function flatPlan(c: CanvasRenderingContext2D, scene: DiagramScene, project: Projector, w: number, h: number) {
  const { p, data, media } = scene.frame!
  const { style: s, radius: r } = p
  c.fillStyle = s.ink.paper
  c.fillRect(0, 0, w, h)
  const bg = p.background && media.get(p.background)?.image
  if (bg) c.drawImage(bg, 0, 0, w, h)
  const [cx, cy] = project([0, 0, 0]),
    [ex, ey] = project([1, 0, 0])
  const k = Math.hypot(ex - cx, ey - cy)
  c.save()
  c.translate(cx, cy)
  c.scale(k, k)
  c.rotate(p.north * degrees)
  const path = (ring: XY[]) => {
    ring.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.closePath()
  }
  c.save()
  c.beginPath()
  path(boundary(r, s.footprint))
  c.clip()
  const map = (scene.surface!.ground.material as MeshLambertMaterial).map as CanvasTexture
  c.drawImage(map.image as HTMLCanvasElement, -r, -r, 2 * r, 2 * r)
  if (s.show.buildings) {
    if (scene.sun.altitude > 0 && s.groundShadows) {
      c.globalAlpha = s.shadow
      c.fillStyle = 'black'
      const a = scene.sun.azimuth * degrees
      c.beginPath()
      for (const b of data.buildings) {
        if (p.changes[b.id]?.hidden) continue
        const length = ((p.changes[b.id]?.height ?? b.height ?? 0) * s.height) / Math.tan(scene.sun.altitude * degrees)
        const dx = -length * Math.sin(a),
          dz = length * Math.cos(a)
        const ring = b.rings[0]
        ring.forEach(([x, z], i) => {
          const [u, v] = ring[(i + 1) % ring.length]
          path([
            [x, z],
            [u, v],
            [u + dx, v + dz],
            [x + dx, z + dz],
          ])
        })
        path(ring.map(([x, z]) => [x + dx, z + dz]))
      }
      c.fill()
    }
    c.globalAlpha = s.opacity
    c.lineWidth = 0.8 / k
    c.strokeStyle = s.ink.edge
    for (const b of data.buildings) {
      if (p.changes[b.id]?.hidden) continue
      c.beginPath()
      b.rings.forEach(path)
      c.fillStyle = buildingInk(p, b)
      c.fill('evenodd')
      if (s.edges) c.stroke()
    }
  }
  if (s.show.trees) {
    c.globalAlpha = s.treeOpacity
    c.fillStyle = s.ink.tree
    for (const tree of treePopulation(data, p)) {
      c.beginPath()
      c.arc(...tree.at, Math.min((tree.height ?? 7) * 0.36, 6) * s.treeHeight, 0, 2 * Math.PI)
      c.fill()
    }
  }
  c.restore()
  for (const source of p.items) {
    const item = resolved(p, source)
    const root = scene.items.get(item.id)
    if (!root || item.kind === 'text') continue
    c.save()
    c.translate(item.x, item.z)
    c.rotate(-root.rotation.y)
    c.scale(root.scale.x, root.scale.z)
    c.fillStyle = c.strokeStyle = item.colour
    c.globalAlpha = item.opacity
    c.lineWidth = 1.6 / k
    const img = item.asset ? media.get(item.asset)?.image : undefined
    const faces = symbolPaths(item.kind)
    if (img) c.drawImage(img, -item.w / 2, -item.d / 2, item.w, item.d)
    else if (faces) {
      c.scale(item.w, item.d)
      for (const rings of faces) {
        c.beginPath()
        rings.forEach(path)
        c.fill('evenodd')
      }
    } else if (item.points) {
      if (item.dash) c.setLineDash([item.dash, item.gap])
      c.beginPath()
      scaledDrawing(item.points, item).forEach(([x, z], idx) => (idx ? c.lineTo(x, z) : c.moveTo(x, z)))
      if (item.kind === 'area') {
        c.closePath()
        if (item.fill) c.fill()
      }
      c.stroke()
    } else if (['sphere', 'pin', 'sun', 'circle', 'cone', 'tree', 'cylinder'].includes(item.kind)) {
      c.beginPath()
      c.ellipse(0, 0, item.w / 2, item.d / 2, 0, 0, Math.PI * 2)
      if (item.kind === 'circle') c.stroke()
      else c.fill()
    } else {
      c.fillRect(-item.w / 2, -item.d / 2, item.w, item.d)
      c.strokeStyle = s.ink.edge
      c.strokeRect(-item.w / 2, -item.d / 2, item.w, item.d)
    }
    c.restore()
  }
  c.restore()
}
