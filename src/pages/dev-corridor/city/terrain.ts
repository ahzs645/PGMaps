import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Mesh, ShaderMaterial, Vector2, Vector3 } from 'three'
import type { CityData, Outline, XY } from './sceneData'
import { clamp, elevationAt, type Relief, type View } from './cityModel'
import type { roofShadows } from './shadows'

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
  }
}
export type CityUniforms = ReturnType<typeof sceneUniforms>

// All shaders use the local coordinate frame and the same smooth boundary. Colours here are display sRGB.
export const cutaway = `
  uniform vec2 lens;
  uniform float radius, cut, light, distanceM;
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

/** One terrain sheet. The colour layers are drawn from local geometry only on a visibility change.
 * Camera, lens, light, selection and year changes update uniforms and never redraw this texture. */
function paint(sheet: HTMLCanvasElement, data: CityData, shown: View['shown']) {
  const ctx = sheet.getContext('2d')!
  const [x0, z0, x1, z1] = data.bounds
  const scale = sheet.width / (x1 - x0)
  ctx.setTransform(scale, 0, 0, sheet.height / (z1 - z0), -x0 * scale, (-z0 * sheet.height) / (z1 - z0))
  ctx.fillStyle = '#122431'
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
      fill(rings, zoneColour(code), '#90aac488')
    }
  if (shown.parks) for (const park of data.parks) fill(park.rings, '#174439', '#348066')
  if (shown.flood) for (const { rings } of data.flood) fill(rings, '#397acf88', '#89beff')
  if (shown.rivers) {
    for (const rings of data.rivers) fill(rings, '#063648', '#31798e')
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
      ctx.strokeStyle = '#89beff82'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.restore()
    }
  }
  if (shown.roads) {
    for (const [kind, width, tint, stripe] of [
      ['street', 12, '#223945', []],
      ['street', 1.25, '#4a6473', []],
      ['rail', 4, '#516375', []],
      ['rail', 2, '#0a161f', [5, 5]],
      ['trail', 2, '#57aa95', [9, 5]],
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
      ctx.strokeStyle = '#092b29'
      ctx.stroke()
      ctx.lineWidth = 3.4
      ctx.strokeStyle = kind === 'shoulder' ? '#7aa790' : '#7dfdb2'
      ctx.setLineDash(kind === 'shared' ? [15, 8] : kind === 'connector' ? [3, 6] : [])
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
}

export const zonesKey = [
  { label: 'Residential', code: 'R', colour: '#274849' },
  { label: 'Commercial', code: 'C', colour: '#614634' },
  { label: 'Industrial', code: 'M', colour: '#483e63' },
  { label: 'Park / institutional', code: 'P', colour: '#254e36' },
  { label: 'Other', code: '', colour: '#3d4a5b' },
]
export const zoneColour = (code: string) => zonesKey.find((z) => code.startsWith(z.code))!.colour

export function terrain(
  data: CityData,
  ground: Ground,
  u: CityUniforms,
  textureSize: number,
  shadow: ReturnType<typeof roofShadows>['uniforms'],
) {
  const { grid, surface } = ground
  const { spacing, side } = grid
  const canvas = document.createElement('canvas')
  canvas.height = canvas.width = textureSize
  const ink = new CanvasTexture(canvas)
  ink.anisotropy = 2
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
  const material = new ShaderMaterial({
    uniforms: {
      ...u,
      ...shadow,
      ink: { value: ink },
      widthM: { value: spacing * (side - 1) },
      baseElevation: { value: elevationAt(grid, [0, 0]) },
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
      `
      varying vec3 p, n;
      varying float depth;
      uniform sampler2D ink,shadeMap;
      uniform float widthM,baseElevation,shadowFactor;
      void main() {
        vec2 uv = (p.xz/widthM+.5);
        vec3 c=texture2D(ink,vec2(uv.x,1.-uv.y)).rgb;
        float a=opening(p.xz);
        float rise=smoothstep(0.,.05,sun.y)*dot(normalize(n),sun);
        c *= (.54+.46*light+clamp(rise,-.5,1.)*.2);
        if(shadowFactor>0.)c*=1.-shadowFactor*texture2D(shadeMap,uv).r*(1.-a);
        float value=(p.y+baseElevation)/10.;
        float contour=1.-smoothstep(0.,.95,abs(fract(value+.5)-.5)/max(.003,fwidth(value)));
        c += vec3(.042,.112,.127)*contour*(1.-a)*smoothstep(.025,.15,length(n.xz));
        c=mix(c,c*.30+vec3(.004,.011,.022),a);
        if(cut>.5 && cut<1.5){
          float edge=length(p.xz-lens)-radius;
          float rim=1.-smoothstep(0.,1.6,abs(edge)/max(fwidth(edge),.3));
          c+=vec3(.18,.58,.62)*rim;
        }
        float border=1.-smoothstep(.47,.50,max(abs(uv.x-.5),abs(uv.y-.5)));
        gl_FragColor=vec4(mix(vec3(.018,.038,.055),c, horizon(depth)*border),1.);
      }`,
  })
  const surfaceMesh = new Mesh(mesh, material)
  let rendered = ''
  return {
    surfaceMesh,
    update({ shown }: View) {
      const key = [shown.roads, shown.flood, shown.rivers, shown.parks, shown.zones, shown.bikeways].join()
      if (key === rendered) return
      rendered = key
      paint(canvas, data, shown)
      ink.needsUpdate = true
    },
    dispose() {
      ink.dispose()
      canvas.height = canvas.width = 1
    },
  }
}
