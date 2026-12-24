import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GROUPS, type Interval, type Site } from '@/lib/drillholes/sites'

export interface SceneHole {
  site: Site
  log: readonly Interval[]
}

const RADIANS = Math.PI / 180
const METERS_PER_DEGREE = 111_320
/** A hole with no direction given is drawn straight down. */
const STRAIGHT_DOWN = -90
const PATH_COLOR = '#94a3b8'
/** A press that moves further than this many pixels turned the view, and chooses nothing. */
const CLICK_PX = 4

/**
 * Every hole of one report, drawn underground and coloured by its geology log. Holes are straight
 * lines from their start direction: the database has no downhole surveys. Returns the clean-up.
 */
export function mountHolesScene(
  element: HTMLElement,
  holes: readonly SceneHole[],
  selected: string,
  onSelect: (id: string) => void,
): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  element.append(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 1e5)
  const orbit = new OrbitControls(camera, renderer.domElement)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.6))
  const sun = new THREE.DirectionalLight(0xffffff, 1.4)
  sun.position.set(1, 2, 1)
  scene.add(sun)

  const mean = (of: (site: Site) => number) => holes.reduce((sum, { site }) => sum + of(site), 0) / holes.length
  const latitude = mean((site) => site.lat)
  const longitude = mean((site) => site.lon)
  const elevations = holes
    .map(({ site }) => site.elevation)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b)
  const middle = elevations[elevations.length >> 1] ?? 0
  const placed = holes.map(({ site, log }) => {
    const azimuth = (site.azimuth ?? 0) * RADIANS
    const dip = (site.dip ?? STRAIGHT_DOWN) * RADIANS
    const top = new THREE.Vector3(
      (site.lon - longitude) * METERS_PER_DEGREE * Math.cos(latitude * RADIANS),
      (site.elevation ?? middle) - middle,
      -(site.lat - latitude) * METERS_PER_DEGREE,
    )
    const direction = new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(dip),
      Math.sin(dip),
      -Math.cos(azimuth) * Math.cos(dip),
    )
    const length = Math.max(1, site.length ?? 0, ...log.map((interval) => interval.to))
    return { site, log, top, direction, length }
  })
  type Placed = (typeof placed)[number]

  // Frame the chosen hole and its neighbours: a report can hold a hole kilometres from the rest.
  const home = placed.find(({ site }) => site.id === selected) ?? placed[0]
  const distances = placed.map(({ top }) => top.distanceTo(home.top)).sort((a, b) => a - b)
  const reach = Math.max(home.length * 1.1, distances[Math.floor(distances.length * 0.6)])
  const near = new THREE.Box3()
  for (const { top, direction, length } of placed)
    if (top.distanceTo(home.top) <= reach)
      near.expandByPoint(top).expandByPoint(top.clone().addScaledVector(direction, length))
  const size = near.getSize(new THREE.Vector3()).length() || 100
  const centre = near.getCenter(new THREE.Vector3())
  const radius = Math.max(1.2, size / 220)

  const grid = new THREE.GridHelper(size * 1.6, 16, 0x94a3b8, 0xcbd5e1)
  grid.position.set(centre.x, near.max.y, centre.z)
  grid.material.transparent = true
  grid.material.opacity = 0.55
  scene.add(grid)

  const up = new THREE.Vector3(0, 1, 0)
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 10)
  const materials = new Map<string, THREE.MeshLambertMaterial>()
  const materialOf = (color: string) => {
    let material = materials.get(color)
    if (!material) materials.set(color, (material = new THREE.MeshLambertMaterial({ color })))
    return material
  }
  const addBar = ({ site, top, direction }: Placed, from: number, to: number, width: number, color: string) => {
    const bar = new THREE.Mesh(cylinder, materialOf(color))
    bar.position.copy(top).addScaledVector(direction, (from + to) / 2)
    bar.quaternion.setFromUnitVectors(up, direction)
    bar.scale.set(width, Math.max(0.05, to - from), width)
    bar.userData.id = site.id
    scene.add(bar)
  }
  for (const hole of placed) {
    const chosen = hole.site.id === selected
    addBar(hole, 0, hole.length, radius * (chosen ? 0.9 : 0.4), PATH_COLOR)
    for (const { from, to, group } of hole.log) addBar(hole, from, to, radius * (chosen ? 2.1 : 1), GROUPS[group].color)
  }

  camera.position.copy(centre).add(new THREE.Vector3(0.75, 0.42, 1).normalize().multiplyScalar(size * 1.05))
  orbit.target.copy(centre)
  const draw = () => {
    const { clientWidth: width, clientHeight: height } = element
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.near = size / 500
    camera.far = size * 20
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }
  orbit.addEventListener('change', draw)
  orbit.update()
  const watch = new ResizeObserver(draw)
  watch.observe(element)
  draw()

  let pressed = { x: 0, y: 0 }
  const press = (event: PointerEvent) => {
    pressed = { x: event.clientX, y: event.clientY }
  }
  const release = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_PX) return
    const box = element.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2,
      ),
      camera,
    )
    const hit = ray.intersectObjects(scene.children).find(({ object }) => object.userData.id)
    if (hit) onSelect(hit.object.userData.id as string)
  }
  element.addEventListener('pointerdown', press)
  element.addEventListener('pointerup', release)
  return () => {
    watch.disconnect()
    orbit.dispose()
    cylinder.dispose()
    grid.dispose()
    for (const material of materials.values()) material.dispose()
    renderer.dispose()
    renderer.domElement.remove()
    element.removeEventListener('pointerdown', press)
    element.removeEventListener('pointerup', release)
  }
}
