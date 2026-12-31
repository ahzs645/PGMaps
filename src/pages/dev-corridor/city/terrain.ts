import { BufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial, Vector2, Vector3, type Texture } from 'three'
import type { CityData, Outline, XY } from './sceneData'
import { lightPictureColour, pictureColour } from '@/lib/theme/picture'
import { clamp, elevationAt, type CityLayer, type Relief, type View } from './cityModel'
import type { roofShadows } from './shadows'
import { CENTRE, paintedSheets } from './sheets'
import { drawInTiles } from './tiles'
import { backdrop, backdropEdge } from './horizon'

export interface Ground {
  grid: Relief
  surface: (point: XY) => number
}

/** Flatten no features against a single city altitude. Always use the same grid for ground and mesh anchors. */
export function makeGround(grid: Relief): Ground {
  const base = elevationAt(grid, [0, 0])
  return { grid, surface: (p) => elevationAt(grid, p) - base }
}

/** Exact display surface for geometry that must follow every mesh fold.
 * Each cell has a NE–SW diagonal. Survey readouts keep their bilinear sampling. */
export function meshHeight(grid: Relief, east: number, south: number) {
  const { side, spacing, elevations } = grid
  const x = clamp(east / spacing + (side - 1) / 2, 0, side - 1)
  const z = clamp(south / spacing + (side - 1) / 2, 0, side - 1)
  const i = Math.min(Math.floor(x), side - 2),
    j = Math.min(Math.floor(z), side - 2)
  const u = x - i,
    v = z - j,
    a = j * side + i
  const nw = elevations[a],
    ne = elevations[a + 1],
    sw = elevations[a + side],
    se = elevations[a + side + 1]
  const y = u + v <= 1 ? nw * (1 - u - v) + ne * u + sw * v : se * (u + v - 1) + ne * (1 - v) + sw * (1 - u)
  return y - elevationAt(grid, [0, 0])
}

export function sceneUniforms() {
  return {
    /** 1 on a light page, 0 on a dark one. `light` below is the daylight. */
    paper: { value: 0 },
    lens: { value: new Vector2() },
    radius: { value: 480 },
    cut: { value: 1 },
    light: { value: 1 },
    sun: { value: new Vector3(0, 1, 0) },
    distanceM: { value: 1000 },
    cutoff: { value: 3000 },
    age: { value: 0 },
    selected: { value: -1 },
    splitPx: { value: 0 },
    /** Below 1 while the pointer is on another surface layer in the Layers list. */
    dimBuildings: { value: 1 },
  }
}
export type CityUniforms = ReturnType<typeof sceneUniforms>

// All shaders use the local coordinate frame and the same smooth boundary. Colours here are display sRGB.
/** The empty ground and sky past the city, for a light page. */
export const PAPER = [0.955, 0.965, 0.975] as const
export const cutaway = `
  const vec3 PAPER = vec3(${PAPER.join(',')});
  uniform vec2 lens;
  uniform float radius, cut, light, distanceM, paper;
  uniform vec3 sun;
  float opening(vec2 p) {
    if (cut < 0.5) return 0.;
    if (cut > 1.5) return 1.;
    float d = length(p - lens);
    return 1. - smoothstep(radius * .86, radius, d);
  }
  float horizon(float z) {
    return 1.-smoothstep(max(distanceM * 1.05, 280.),max(distanceM * 2.3, 1520.),z);
  }
`

/** What the terrain sheet is drawn with, for each page. */
const DARK_GROUND = {
  land: '#122431',
  zone: '#90aac488',
  park: ['#174439', '#348066'],
  flood: ['#397acf88', '#89beff'],
  river: ['#063648', '#31798e'],
  overlap: '#89beff82',
  street: '#223945',
  streetLine: '#4a6473',
  rail: '#516375',
  railGap: '#0a161f',
  trail: '#57aa95',
  bikeEdge: '#092b29',
  shoulder: '#7aa790',
  bikeway: '#7dfdb2',
} as const
type GroundInk = {
  [K in keyof typeof DARK_GROUND]: (typeof DARK_GROUND)[K] extends string ? string : readonly [string, string]
}
const LIGHT_GROUND: GroundInk = {
  land: '#e4eaed',
  zone: '#6d859988',
  park: ['#c8dfcd', '#7fb491'],
  flood: ['#5b8fd455', '#3f74c4'],
  river: ['#a9cfe2', '#5f9ab8'],
  overlap: '#3f74c46b',
  street: '#fbfcfd',
  streetLine: '#a9b8c1',
  rail: '#8393a0',
  railGap: '#f1f4f6',
  trail: '#3a8f78',
  bikeEdge: '#ffffff',
  shoulder: '#5b8a72',
  bikeway: lightPictureColour('#7dfdb2'),
}

/** How much of the other surface layers is left while the pointer is on one in the Layers list. */
export const FADED = 0.2

/** The layers painted on the ground, in the ink that picks one out from the Layers list. Zones keep their own. */
const FOCUS_COLOUR = {
  roads: '#a9cbe2',
  parks: '#4fd39b',
  rivers: '#3fa9d8',
  flood: '#7fafff',
  zones: '#bf97db',
  bikeways: '#7dfdb2',
} as const
type GroundLayer = keyof typeof FOCUS_COLOUR
const onGround = (layer: CityLayer | null): layer is GroundLayer => layer !== null && layer in FOCUS_COLOUR
function focusInk(layer: GroundLayer, light: boolean): GroundInk {
  const c = pictureColour(FOCUS_COLOUR[layer], light)
  return {
    ...{ land: '#0000', zone: c, park: [c, c], flood: [c, c], river: [c, c], overlap: c, street: c, streetLine: c },
    ...{ rail: c, railGap: c, trail: c, bikeEdge: c, shoulder: c, bikeway: c },
  }
}

/** Paints the part of the ground inside `box`. The colour layers are drawn from local geometry only on a visibility change.
 * Camera, lens, light, selection and year changes update uniforms and never redraw this texture. */
function paint(
  sheet: HTMLCanvasElement,
  box: CityData['bounds'],
  data: CityData,
  shown: Partial<View['shown']>,
  ink: GroundInk,
  light: boolean,
) {
  const ctx = sheet.getContext('2d')!
  const [x0, z0, x1, z1] = box
  const scale = sheet.width / (x1 - x0)
  ctx.setTransform(scale, 0, 0, sheet.height / (z1 - z0), -x0 * scale, (-z0 * sheet.height) / (z1 - z0))
  ctx.clearRect(x0, z0, x1 - x0, z1 - z0)
  ctx.fillStyle = ink.land
  ctx.fillRect(x0, z0, x1 - x0, z1 - z0)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const trace = (path: XY[]) => {
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i]
      if (!i) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
  }
  const fill = (rings: Outline, base: string, line: string) => {
    ctx.beginPath()
    for (const ring of rings) {
      trace(ring)
      ctx.closePath()
    }
    ctx.fillStyle = base
    ctx.fill('evenodd')
    ctx.lineWidth = 1.25
    ctx.strokeStyle = line
    ctx.stroke()
  }
  if (shown.zones)
    for (const { rings, code } of data.zones) {
      fill(rings, zoneColour(code, light), ink.zone)
    }
  if (shown.parks) for (const park of data.parks) fill(park.rings, ...ink.park)
  if (shown.flood) for (const { rings } of data.flood) fill(rings, ...ink.flood)
  if (shown.rivers) {
    for (const rings of data.rivers) fill(rings, ...ink.river)
    // The OCP designation extends into the river. Keep its overlap visible
    // and selectable without painting over the islands or erasing bridges.
    if (shown.flood) {
      ctx.save()
      for (const polygons of [data.rivers, data.flood.map((area) => area.rings)]) {
        ctx.beginPath()
        for (const rings of polygons) {
          for (const ring of rings) {
            trace(ring)
            ctx.closePath()
          }
        }
        ctx.clip('evenodd')
      }
      ctx.beginPath()
      for (let x = x0 - (z1 - z0); x < x1; x += 32) {
        ctx.moveTo(x, z1)
        ctx.lineTo(x + (z1 - z0), z0)
      }
      ctx.strokeStyle = ink.overlap
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.restore()
    }
  }
  if (shown.roads) {
    for (const [kind, width, tint, stripe] of [
      ['street', 12, ink.street, []],
      ['street', 1.25, ink.streetLine, []],
      ['rail', 4, ink.rail, []],
      ['rail', 2, ink.railGap, [5, 5]],
      ['trail', 2, ink.trail, [9, 5]],
    ] as const) {
      ctx.beginPath()
      for (const road of data.roads) if (road.kind === kind) trace(road.path)
      ctx.strokeStyle = tint
      ctx.setLineDash([...stripe])
      ctx.lineWidth = width
      ctx.stroke()
    }
    ctx.setLineDash([])
  }
  if (shown.bikeways) {
    for (const { path, kind } of data.bikeways ?? []) {
      ctx.beginPath()
      trace(path)
      ctx.lineWidth = 5
      ctx.strokeStyle = ink.bikeEdge
      ctx.stroke()
      ctx.lineWidth = 3.4
      ctx.strokeStyle = kind === 'shoulder' ? ink.shoulder : ink.bikeway
      ctx.setLineDash(kind === 'shared' ? [15, 8] : kind === 'connector' ? [3, 6] : [])
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
}

export const zonesKey = [
  { label: 'Residential', code: 'R', colour: '#274849', light: '#e6dfb8' },
  { label: 'Commercial', code: 'C', colour: '#614634', light: '#f0c9b0' },
  { label: 'Industrial', code: 'M', colour: '#483e63', light: '#d3c8ec' },
  { label: 'Park / institutional', code: 'P', colour: '#254e36', light: '#bfdcc4' },
  { label: 'Other', code: '', colour: '#3d4a5b', light: '#ccd5de' },
]
export const zoneColour = (code: string, light: boolean) =>
  zonesKey.find((z) => code.startsWith(z.code))![light ? 'light' : 'colour']

export function terrain(
  data: CityData,
  ground: Ground,
  u: CityUniforms,
  textureSize: number,
  shadow: ReturnType<typeof roofShadows>['uniforms'],
) {
  const { grid, surface } = ground
  const { spacing, side } = grid
  const ink = paintedSheets(data.bounds, textureSize)
  const mesh = new BufferGeometry()
  const points: number[] = [],
    indices: number[] = []
  const half = (side - 1) / 2
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const x = (i - half) * spacing,
        z = (j - half) * spacing
      points.push(x, surface([x, z]), z)
      if (i < side - 1 && j < side - 1) {
        const a = j * side + i
        indices.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
      }
    }
  }
  mesh.setAttribute('position', new Float32BufferAttribute(points, 3))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  const shared = {
    ...u,
    shadowFactor: shadow.factor,
    baseElevation: { value: elevationAt(grid, [0, 0]) },
    outer: { value: backdropEdge(grid) },
    edgeM: { value: spacing * half },
    /** 0 as it is, 1 faded, 2 faded with `focusMap` picked out, 3 with the roof shadows picked out. */
    focused: { value: 0 },
  }
  /** The ground on one of the two sheets. The middle one has the finer ink and shadows. */
  const drawn = (part: 'whole' | 'middle', width: number) =>
    new ShaderMaterial({
      uniforms: {
        ...shared,
        ink: { value: ink[part] },
        shadeMap: shadow[part],
        focusMap: { value: null as Texture | null },
        widthM: { value: width },
      },
      vertexShader: `
      varying vec3 p, n;
      varying float depth;
      void main(){
        p = position;
        n = normal;
        vec4 here = modelViewMatrix*vec4(position,1.);
        depth = -here.z;
        gl_Position = projectionMatrix*here;
      }`,
      fragmentShader:
        cutaway +
        backdrop +
        `
      varying vec3 p, n;
      varying float depth;
      uniform sampler2D ink,shadeMap,focusMap;
      uniform float widthM,edgeM,baseElevation,shadowFactor,focused;
      void main() {
        vec2 uv = (p.xz/widthM+.5);
        vec3 c=texture2D(ink,vec2(uv.x,1.-uv.y)).rgb;
        float a=opening(p.xz);
        float rise=smoothstep(0.,.05,sun.y)*dot(normalize(n),sun);
        c *= mix(.54+.46*light,.86+.14*light,paper)+clamp(rise,-.5,1.)*mix(.2,.1,paper);
        float shade=texture2D(shadeMap,uv).r;
        if(shadowFactor>0.)c*=1.-shadowFactor*mix(1.,.42,paper)*shade*(1.-a);
        float slope=fwidth(p.y);
        float value=(p.y+baseElevation)/10.;
        float contour=1.-smoothstep(0.,.95,abs(fract(value+.5)-.5)/max(.003,slope/10.));
        c += mix(vec3(.042,.112,.127),vec3(-.16,-.12,-.09),paper)*contour*(1.-a)*smoothstep(.025,.15,length(n.xz));
        if(focused>.5)c=mix(c*.42,mix(c,PAPER,.6),paper);
        c=mix(c,mix(c*.30+vec3(.004,.011,.022),c*.28+vec3(.70,.705,.71),paper),a);
        if(focused>2.5){
          c=mix(c,mix(vec3(.50,.62,.86),vec3(.27,.36,.52),paper),.8*shade);
        }else if(focused>1.5){
          vec4 picked=texture2D(focusMap,vec2(uv.x,1.-uv.y));
          c=c*(1.-picked.a)+picked.rgb;
        }
        if(cut>.5 && cut<1.5){
          float edge=length(p.xz-lens)-radius;
          float rim=1.-smoothstep(0.,1.6,abs(edge)/max(fwidth(edge),.3));
          c=mix(c+vec3(.18,.58,.62)*rim,mix(c,vec3(0.,.42,.58),rim*.75),paper);
        }
        // The city fades into the hills that go on past it.
        float border=1.-smoothstep(.94,1.,max(abs(p.x),abs(p.z))/edgeM);
        float kept=horizon(depth)*border;
        if(kept<1.)c=mix(backdropColour(p,normalize(n),baseElevation,depth,slope),c,kept);
        gl_FragColor=vec4(c,1.);
      }`,
    })
  const whole = drawn('whole', spacing * (side - 1)),
    middle = drawn('middle', CENTRE * 2)
  const surfaceMesh = new Mesh(mesh, whole)
  drawInTiles(surfaceMesh, 3, (...at) => (Math.max(...at.map(Math.abs)) < CENTRE ? middle : whole))
  let rendered = ''
  let picked: ReturnType<typeof paintedSheets> | null = null,
    pickedKey = ''
  return {
    surfaceMesh,
    update({ shown }: View, light: boolean) {
      const key = [shown.roads, shown.flood, shown.rivers, shown.parks, shown.zones, shown.bikeways, light].join()
      if (key === rendered) return
      rendered = key
      ink.paint((canvas, box) => paint(canvas, box, data, shown, light ? LIGHT_GROUND : DARK_GROUND, light))
    },
    /** Fades the ground, and picks `layer` out of it when it is drawn there. */
    focus(layer: CityLayer | null, light: boolean) {
      shared.focused.value = layer === null ? 0 : onGround(layer) ? 2 : layer === 'shadows' ? 3 : 1
      if (!onGround(layer) || pickedKey === layer + light) return
      pickedKey = layer + light
      if (!picked) {
        // Made at the first hover: many visits never point at a ground layer.
        picked = paintedSheets(data.bounds, Math.min(2048, textureSize))
        picked.whole.premultiplyAlpha = picked.middle.premultiplyAlpha = true
        whole.uniforms.focusMap.value = picked.whole
        middle.uniforms.focusMap.value = picked.middle
      }
      picked.paint((canvas, box) => paint(canvas, box, data, { [layer]: true }, focusInk(layer, light), light))
    },
    dispose() {
      middle.dispose()
      picked?.dispose()
      ink.dispose()
    },
  }
}
