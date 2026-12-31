import * as T from 'three'
import type { XY } from '../../city/sceneData'
import type { Item, Project } from '../model'
import type { Context } from '../site'
import { degrees, skyPoint, solarDay, type Sun } from '../sun'
import type { Selection } from '../state/project'
import type { Photo } from '../world'
import { type Media } from './media'
import { animateObject, objectMesh, reposition } from './objects'
import { cleanup, siteMesh, type Pick } from './siteMesh'
import { parallels, type Arcs, type Point3, type Projector, drawCaption, drawNote, drawSky } from './sky'

export type Frame = {
  p: Project
  data: Context
  photo?: Photo
  media: Media
  selected: Selection
  draft: XY[]
  area: boolean
  animate: boolean
}
const northAxis = new T.Vector3(0, 1, 0)
const cacheKey = (p: Project) => {
  const { style: s } = p
  const { show, ink } = s
  return JSON.stringify([
    p.radius,
    s.footprint,
    s.terrain,
    s.elevation,
    s.relief,
    s.foundation,
    s.edges,
    s.split,
    s.feather,
    s.solid,
    s.thickness,
    s.height,
    s.opacity,
    s.treeHeight,
    s.treeOpacity,
    s.density,
    s.roadWidth,
    s.roadOpacity,
    s.waterOpacity,
    s.parkOpacity,
    s.basemap,
    s.mapOpacity,
    s.contourStep,
    s.gridStep,
    s.groundShadows,
    s.faceShadows,
    s.quality,
    show.buildings,
    show.trees,
    show.roads,
    show.parks,
    show.water,
    show.landUse,
    show.primary,
    show.secondary,
    show.local,
    show.education,
    show.health,
    show.civic,
    show.utility,
    show.mains,
    show.flood,
    show.zones,
    show.lights,
    show.grid,
    show.contours,
    ink.paper,
    ink.base,
    ink.ground,
    ink.edge,
    ink.building,
    ink.tree,
    ink.park,
    ink.road,
    ink.secondary,
    ink.local,
    ink.water,
    ink.education,
    ink.health,
    ink.civic,
    ink.utility,
    ink.ring,
    ink.contour,
    ink.hour,
  ])
}
type Model = ReturnType<typeof siteMesh>
const point = new T.Vector3()

/** Reuse a single scene across clock, camera and presentation-board frames. */
export class DiagramScene {
  readonly scene = new T.Scene()
  shadowVersion = 0
  readonly axis = new T.Group()
  readonly fill = new T.HemisphereLight(0xffffff, 0xc4cbd1, 1.9)
  readonly lamp = new T.DirectionalLight(0xfffaf3, 1.45)
  readonly items = new Map<string, T.Group>()
  readonly background = new T.Color()
  readonly ray = new T.Raycaster()
  surface?: Model
  frame?: Frame
  arcs: Arcs = []
  sun!: Sun
  private surfaceKey = ''
  private arcKey = ''
  private dayKey = ''
  private day?: ReturnType<typeof solarDay>
  private picture?: T.Texture
  private image?: HTMLImageElement
  constructor() {
    this.scene.add(this.axis, this.fill, this.lamp, this.lamp.target)
    this.lamp.castShadow = true
    this.lamp.shadow.bias = -0.00013
    this.lamp.shadow.radius = 1.5
  }
  set(frame: Frame) {
    const { p, data, photo, media } = frame,
      { style, site, clock } = p
    const last = this.frame
    const key = cacheKey(p)
    const rebuild =
      !this.surface ||
      last?.data !== data ||
      last.photo !== photo ||
      last.p.changes !== p.changes ||
      last.p.hideTrees !== p.hideTrees ||
      key !== this.surfaceKey
    if (rebuild) {
      const next = siteMesh(p, data, photo)
      if (this.surface) cleanup(this.surface.group)
      this.axis.add(next.group)
      this.surface = next
      this.surfaceKey = key
    }
    const image = p.background ? media.get(p.background)?.image : undefined
    if (image !== this.image) {
      this.picture?.dispose()
      this.image = image
      this.picture = undefined
      if (image) {
        this.picture = new T.Texture(image)
        this.picture.colorSpace = T.SRGBColorSpace
        this.picture.needsUpdate = true
      }
    }
    this.scene.background = this.picture ?? this.background.set(style.ink.paper)
    this.axis.rotation.y = -p.north * degrees
    const materials = last?.p.materials !== p.materials
    const itemChange =
      rebuild ||
      materials ||
      last?.p.items !== p.items ||
      last.p.groups !== p.groups ||
      last.p.style.show.objects !== style.show.objects ||
      last.p.style.scale !== style.scale ||
      last.media !== media
    if (itemChange)
      this.syncItems(frame, rebuild || materials || last?.media !== media || last?.p.style.scale !== style.scale)
    const dayKey = [site.lat, site.lng, site.zone, clock.date, clock.offset, clock.dst].join('/')
    if (dayKey !== this.dayKey || !this.day) {
      this.day = solarDay(site, clock)
      this.dayKey = dayKey
    }
    const sun = this.day.at(clock.minute)
    if (
      itemChange ||
      last?.p.north !== p.north ||
      last.p.style.shadow !== style.shadow ||
      this.sun?.altitude !== sun.altitude ||
      this.sun.azimuth !== sun.azimuth ||
      last.animate !== frame.animate
    )
      this.shadowVersion++
    this.sun = sun
    const arcKey = dayKey + style.ink.path + JSON.stringify(style.months)
    if (arcKey !== this.arcKey) {
      this.arcs = parallels(p)
      this.arcKey = arcKey
    }
    this.frame = frame
    this.daylight(p)
    this.axis.updateMatrixWorld(true)
  }
  private syncItems({ p, media }: Frame, rebuild: boolean) {
    const visible = p.style.show.objects
      ? p.items.filter((i) => p.groups.some((g) => g.id === i.group && g.visible))
      : []
    const kept = new Map(visible.map((i) => [i.id, i]))
    for (const [id, obj] of this.items) {
      const next = kept.get(id)
      if (!rebuild && next && (next === obj.userData.source || reposition(obj, next, p, this.surface!.sample))) continue
      cleanup(obj)
      this.items.delete(id)
    }
    for (const item of visible)
      if (!this.items.has(item.id)) {
        const root = objectMesh(item, p, this.surface!.sample, media)
        this.items.set(item.id, root)
        this.axis.add(root)
      }
  }
  private daylight({ radius: r, style: s, north }: Project) {
    const on = this.sun.altitude > 0
    const distance = r * 6 + 1200
    const target = this.lamp.target.position.set(0, s.elevation, 0)
    this.lamp.position
      .set(...skyPoint(this.sun, distance))
      .applyAxisAngle(northAxis, -north * degrees)
      .add(target)
    const power = on ? Math.min(1, this.sun.altitude / 8) : 0
    this.lamp.intensity = power * 2.1
    this.fill.intensity = 3.12 - power * 1.57
    this.lamp.castShadow = on && (s.groundShadows || s.faceShadows) && s.shadow > 0
    const side = r * (s.footprint === 'circle' ? 1.22 : 1.55)
    const shadow = this.lamp.shadow
    shadow.intensity = s.shadow
    shadow.normalBias = r * 0.00031
    const pixels = { low: 1024, medium: 2048, high: 4096 }[s.quality]
    if (shadow.mapSize.width !== pixels) {
      shadow.map?.dispose()
      shadow.map = null
      shadow.mapSize.set(pixels, pixels)
    }
    const cam = shadow.camera
    cam.left = cam.bottom = -side
    cam.right = cam.top = side
    cam.near = 0.5
    cam.far = distance + 2 * r + 800
    cam.updateProjectionMatrix()
  }
  animate(ms: number, animate: boolean) {
    for (const obj of this.items.values()) {
      animateObject(obj, this.frame!.p, ms, animate)
      if (animate && obj.userData.item.motion !== 'still') this.shadowVersion++
    }
  }
  local(world: T.Vector3): XY {
    const local = this.axis.worldToLocal(world.clone())
    return [local.x, local.z]
  }
  ground([x, z]: XY): Point3 {
    return [x, this.surface!.sample([x, z]), z]
  }
  projector(camera: T.Camera, width: number, height: number): Projector {
    camera.updateMatrixWorld()
    return (xyz) => {
      point
        .set(...xyz)
        .applyMatrix4(this.axis.matrixWorld)
        .project(camera)
      return [((point.x + 1) * width) / 2, ((1 - point.y) * height) / 2]
    }
  }
  pick(camera: T.Camera, uv: T.Vector2, xy: XY, project: Projector): { selection: Selection; at?: XY } {
    this.ray.setFromCamera(uv, camera as T.OrthographicCamera)
    this.ray.params.Line.threshold = 1
    const hit = this.surface && this.ray.intersectObject(this.surface.ground, false)[0]
    const at = hit ? this.local(hit.point) : undefined
    for (const obj of this.items.values()) {
      const i: Item = obj.userData.item
      if (i.kind !== 'text' && !i.caption) continue
      const [x, y] = project([obj.position.x, obj.position.y + i.h * obj.scale.y, obj.position.z])
      if (Math.abs(xy[0] - x) < Math.min(i.name.length * 6, 140) && Math.abs(xy[1] - y + 10) < 16)
        return { selection: { kind: 'items', ids: [i.id] }, at }
    }
    const hits = this.ray.intersectObject(this.axis, true)
    for (const result of hits) {
      if (!result.object.visible) continue
      let obj: T.Object3D | null = result.object
      if (obj === this.surface?.ground) break
      while (obj) {
        const pick: Pick | undefined = obj.userData.pick
        if (pick) return { selection: pick(result), at }
        obj = obj.parent
      }
    }
    return { selection: null, at }
  }
  overlay(
    c: CanvasRenderingContext2D,
    width: number,
    height: number,
    project: Projector,
    elapsed: number,
    units: number,
    hud = true,
    editing = true,
    suns?: number[],
  ) {
    const { p, animate, draft, area, selected } = this.frame!
    drawSky({
      c,
      width,
      height,
      p,
      project,
      sun: this.sun,
      daylight: this.day!.events.daylightMs / 3600000,
      arcs: this.arcs,
      elapsed,
      animate,
      hud: editing ? p.style.hud && hud : hud,
      units,
      otherSuns: suns?.map((m) => this.day!.at(m)),
    })
    const colour = p.style.ink.sun
    c.save()
    c.lineJoin = 'round'
    const dot = ([x, y]: XY, r: number) => {
      c.beginPath()
      c.arc(x, y, r * units, 0, 2 * Math.PI)
      c.fillStyle = colour
      c.fill()
      c.lineWidth = 2 * units
      c.strokeStyle = p.style.ink.paper
      c.stroke()
    }
    function outline(points: XY[], close: boolean) {
      if (!points.length) return
      c.beginPath()
      points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
      if (close) c.closePath()
      c.strokeStyle = p.style.ink.paper
      c.lineWidth = 4 * units
      c.stroke()
      c.strokeStyle = colour
      c.lineWidth = 2 * units
      c.stroke()
      if (close) {
        c.fillStyle = colour + '36'
        c.fill('evenodd')
      }
    }
    for (const obj of this.items.values()) {
      const i: Item = obj.userData.item
      const { x, y, z } = obj.position
      const at = project([x, y + i.h * obj.scale.y, z])
      if (i.kind === 'text') {
        const end = project([x + i.h, y, z])
        const start = project([x, y, z])
        c.globalAlpha = i.opacity
        drawNote(
          c,
          i,
          at,
          Math.hypot(end[0] - start[0], end[1] - start[1]) * p.style.text * obj.scale.y,
          p.style.ink.paper,
          units,
        )
        c.globalAlpha = 1
      } else if (i.caption) drawCaption(c, i, at, p.style, units)
      if (editing && selected?.kind === 'items' && selected.ids.includes(i.id)) {
        if (i.kind !== 'text')
          outline(
            [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ].map(([a, b]) => {
              const v = new T.Vector3(a * i.w * 0.55, 0, b * i.d * 0.55)
                .multiply(obj.scale)
                .applyQuaternion(obj.quaternion)
                .add(obj.position)
              return project(v.toArray())
            }),
            true,
          )
        dot(at, 4)
      }
    }
    if (editing) {
      if (selected?.kind === 'building') {
        const b = this.frame!.data.buildings.find((b) => b.id === selected.id)
        if (b && p.style.show.buildings && !p.changes[b.id]?.hidden) {
          const h = this.surface!.sample(b.at) + (p.changes[b.id]?.height ?? b.height ?? 0.25) * p.style.height
          outline(
            b.rings[0].map(([x, z]) => project([x, h, z])),
            true,
          )
        }
      }
      if (selected?.kind === 'tree') {
        const tree = this.frame!.data.trees.find((t) => t.id === selected.id)
        if (tree && p.style.show.trees) dot(project(this.ground(tree.at)), 5)
      }
      const drawing = draft.map((v) => project(this.ground(v)))
      outline(drawing, area && drawing.length >= 3)
      drawing.forEach((v, i) => dot(v, i === 0 ? 5 : 3))
    }
    c.restore()
  }
  dispose() {
    cleanup(this.axis)
    this.picture?.dispose()
    this.lamp.dispose()
    this.items.clear()
  }
}
