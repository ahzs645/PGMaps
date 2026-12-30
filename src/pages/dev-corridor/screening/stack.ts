import {
  BufferGeometry,
  DataTexture,
  GridHelper,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Raycaster,
  RedFormat,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from 'three'
import { disposeParts, sizeRenderer, viewPoint } from '@/lib/three/stage'
import { at, fromLngLat, LAND, type Grid } from './model'
import { palettes } from './sheets'

export interface Frame {
  width: number
  height: number
  tier: number
  zoom: number
  panX: number
  panY: number
  yaw: number
  pitch: number
  focus: number
  light: boolean
}
export interface Projection {
  scale: number
  heading: number
  x: number
  y: number
  groundY: number
  hit: (x: number, y: number) => number | null
}

const vertexShader = `
  varying vec2 cell;
  void main() {
    cell = vec2(uv.x, 1. - uv.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`

// Palette lookup happens before downsampling. Averaging the class indices
// themselves would create colours with no corresponding class on the ground.
const fragmentShader = `
  uniform sampler2D sheet;
  uniform sampler2D colours;
  uniform float emphasis;
  uniform float visibleFraction;
  varying vec2 cell;
  vec4 readCell(vec2 p){
    float index = texture2D(sheet, p).r * 255.;
    vec4 colour = texture2D(colours, vec2((index + .5)/256., .5));
    colour.a *= mix(.36, 1., emphasis);
    return vec4(colour.rgb * colour.a, colour.a);
  }
  void main() {
    vec2 dx=dFdx(cell)*.25;
    vec2 dy=dFdy(cell)*.25;
    vec4 colour = (readCell(cell-dx-dy) + readCell(cell-dx+dy) +
                   readCell(cell+dx-dy) + readCell(cell+dx+dy))*.25;
    if (colour.a < .005) discard;
    gl_FragColor = vec4(colour.rgb/colour.a, colour.a*visibleFraction);
  }
`

/** Actual BC Albers geometry in km. Raise the relief 10× for legibility.
 * Data surfaces stay parallel so every vertical guide passes through the
 * same cell at each step. Draw only on input, resize or a step transition. */
export function makeStack(canvas: HTMLCanvasElement, grid: Grid, sheets: Uint8Array[]) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
  if (!context) return null
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 12000)
  const { width: w, height: h, metres } = grid
  const geometry = new PlaneGeometry(w, h).rotateX(-Math.PI / 2)
  const ground = new PlaneGeometry(w, h, 270, 230).rotateX(-Math.PI / 2)
  const position = ground.attributes.position
  for (let j = 0; j < position.count; j++) {
    const i = at(grid, position.getX(j) + w / 2, position.getZ(j) + h / 2)
    if (i !== null) position.setY(j, Math.max(0, metres[i]) * 0.01)
  }
  const colours = { dark: new DataTexture(palettes.dark, 256, 1), light: new DataTexture(palettes.light, 256, 1) }
  colours.dark.needsUpdate = colours.light.needsUpdate = true
  const planes = sheets.map((sheet, index) => {
    const map = new DataTexture(sheet, w, h, RedFormat)
    map.needsUpdate = true
    const material = new ShaderMaterial({
      uniforms: {
        sheet: { value: map },
        colours: { value: colours.dark },
        emphasis: { value: 1 },
        visibleFraction: { value: 1 },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    })
    const mesh = new Mesh(index === 0 ? ground : geometry, material)
    mesh.renderOrder = index + 1
    scene.add(mesh)
    return { mesh, map, material }
  })
  // Fit to the projected footprint, avoiding empty corners of the bounding box.
  const outline: [number, number][] = []
  for (let y = 0; y < h; y += 5) {
    const row = y * w
    for (let x = 0; x < w; x++)
      if (grid.flags[row + x] & LAND) {
        outline.push([x - w / 2, y - h / 2])
        break
      }
    for (let x = w - 1; x >= 0; x--)
      if (grid.flags[row + x] & LAND) {
        outline.push([x - w / 2, y - h / 2])
        break
      }
  }
  const anchors = [
    [-128.6, 54.52],
    [-121.9, 56.24],
    [-119.5, 49.89],
    [-131.8, 58.75],
  ]
  const poles: Vector3[] = []
  for (const [lng, lat] of anchors) {
    const i = fromLngLat(grid, lng, lat)
    if (i === null) continue
    const x = (i % w) + 0.5 - w / 2,
      z = Math.floor(i / w) + 0.5 - h / 2
    poles.push(new Vector3(x, 0, z), new Vector3(x, 1, z))
  }
  const guides = new LineSegments(
    new BufferGeometry().setFromPoints(poles),
    new LineBasicMaterial({
      color: 0x89d0db,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
  )
  guides.renderOrder = 7
  scene.add(guides)
  const lattice = new GridHelper(2200, 22, 0xffffff, 0xffffff)
  lattice.material.transparent = true
  lattice.material.opacity = 0.16
  lattice.position.y = -13
  scene.add(lattice)
  const ray = new Raycaster()
  let lastWidth = 0,
    lastHeight = 0
  function draw(frame: Frame): Projection {
    const { width, height, tier, zoom, panX, panY, yaw, pitch, focus, light } = frame
    if (width !== lastWidth || height !== lastHeight) {
      sizeRenderer(renderer, width, height, 1.6)
      lastWidth = width
      lastHeight = height
    }
    const tilt = pitch + 0.31 * Math.max(0, 1 - tier / 5)
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      e = Math.sin(tilt),
      f = Math.cos(tilt)
    const gap = 117
    const lift = tier * gap
    let left = Infinity,
      right = -Infinity,
      top = -Infinity,
      bottom = Infinity
    for (const [x, z] of outline) {
      const u = c * x - s * z,
        v = -e * (s * x + c * z)
      left = Math.min(left, u)
      right = Math.max(right, u)
      bottom = Math.min(bottom, v)
      top = Math.max(top, v + lift * f)
    }
    const scale = zoom * Math.min((width * 0.94) / (right - left), (height * 0.92) / (top - bottom + 35))
    const u = (left + right) / 2 - panX / scale,
      v = (top + bottom) / 2 + 8 + panY / scale
    camera.position.set(s * f * 5000, e * 5000, c * f * 5000)
    camera.lookAt(0, 0, 0)
    camera.left = u - width / 2 / scale
    camera.right = u + width / 2 / scale
    camera.bottom = v - height / 2 / scale
    camera.top = v + height / 2 / scale
    camera.updateProjectionMatrix()
    for (const [i, { mesh, material }] of planes.entries()) {
      mesh.visible = i < tier + 1
      material.uniforms.colours.value = colours[light ? 'light' : 'dark']
      mesh.position.y = Math.min(i, tier) * gap
      material.uniforms.emphasis.value = i === 0 ? 1 : Math.max(0, 1 - Math.abs(tier - i))
      material.uniforms.visibleFraction.value =
        i === 0 ? 1 - 0.25 * Math.min(1, tier) : Math.min(1, Math.max(0, tier + 1 - i))
    }
    guides.scale.y = lift
    guides.material.color.set(light ? 0x2f7d8a : 0x89d0db)
    lattice.material.color.set(light ? 0x7f9aa6 : 0x28505b)
    guides.visible = tier > 0
    renderer.render(scene, camera)
    const pin = new Vector3((focus % w) + 0.5 - w / 2, lift, Math.floor(focus / w) + 0.5 - h / 2)
    const foot = pin.clone()
    foot.y = metres[focus] * 0.01
    if (tier === 0) pin.y = foot.y
    pin.project(camera)
    foot.project(camera)
    return {
      scale,
      heading: (Math.atan2(s, c * e) * 180) / Math.PI,
      x: ((pin.x + 1) * width) / 2,
      y: ((1 - pin.y) * height) / 2,
      groundY: ((1 - foot.y) * height) / 2,
      hit: (x, y) => {
        ray.setFromCamera(viewPoint(x, y, width, height), camera)
        for (let i = Math.round(tier); i >= 0; i--) {
          const hit = ray.intersectObject(planes[i].mesh, false)[0]
          if (hit) {
            const id = at(grid, hit.point.x + w / 2, hit.point.z + h / 2)
            if (id !== null) return id
          }
        }
        return null
      },
    }
  }
  return {
    draw,
    invalidate() {
      for (const { map } of planes) map.needsUpdate = true
    },
    dispose() {
      for (const { map, material } of planes) {
        map.dispose()
        material.dispose()
      }
      ground.dispose()
      geometry.dispose()
      disposeParts([guides])
      lattice.dispose()
      colours.dark.dispose()
      colours.light.dispose()
      renderer.dispose()
    },
  }
}
