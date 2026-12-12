import { useEffect, useRef, useState } from 'react'
import { PHOTO_LINE_FADE } from '@/lib/fieldNotes/photoLines'
import { terrainMesh, type Scene, type Rings } from '@/lib/fieldNotes/scene'

const vertex = `
attribute vec4 p;
uniform vec3 eye;
uniform vec4 view;
varying mediump vec4 shade;
uniform float opacity;
uniform vec2 layers;
uniform bool picking;
void main(){
 vec3 d=p.xyz-eye;
 float horizontal=d.x*sin(view.x)+d.y*cos(view.x);
 float forward=horizontal*cos(view.y)+d.z*sin(view.y);
 vec2 screen=vec2((d.x*cos(view.x)-d.y*sin(view.x))/view.w,d.z*cos(view.y)-horizontal*sin(view.y));
 gl_Position=vec4(screen*view.z,forward-1.,forward);
 gl_PointSize=7.;
 if(p.w>1.){
   bool field=p.w>2.5;
   if((field ? layers.y : layers.x)<.5) gl_Position=vec4(2.,2.,2.,1.);
   float distanceFactor=max(0.,length(d)-${PHOTO_LINE_FADE.startMeters}.)/${PHOTO_LINE_FADE.halfAfterMeters}.;
   float alpha=max(${PHOTO_LINE_FADE.minimum},1./(1.+distanceFactor*distanceFactor));
   shade=picking ? vec4(field?1.:0.,1.,0.,1.) : vec4(field?vec3(.23,.93,1.):vec3(1.,.72,.10),alpha);
   return;
 }

 vec3 ground=mix(vec3(.045,.19,.23),vec3(.67,.78,.48),p.w);
 ground=mix(ground,vec3(.76,.82,.72),smoothstep(40.,220.,d.z)*.5);
 float mist=clamp(forward/1800.,0.,.72);
 shade=picking ? vec4(0.,0.,0.,1.) : vec4(mix(ground,vec3(.72,.84,.92),mist),opacity);
}`
function renderer(canvas: HTMLCanvasElement, scene: Scene, polygons: Rings) {
  const mesh = terrainMesh(scene, polygons)
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    premultipliedAlpha: true,
  })
  if (!gl) throw Error('WebGL is unavailable on this device.')
  const program = gl.createProgram()!
  for (const [kind, code] of [
    [gl.VERTEX_SHADER, vertex],
    [
      gl.FRAGMENT_SHADER,
      'precision mediump float; varying mediump vec4 shade; void main(){gl_FragColor=vec4(shade.rgb*shade.a,shade.a);}',
    ],
  ] as const) {
    const shader = gl.createShader(kind)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Cannot render this scene.')
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, mesh.terrain.byteLength + mesh.outlines.byteLength, gl.STATIC_DRAW)
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.terrain)
  gl.bufferSubData(gl.ARRAY_BUFFER, mesh.terrain.byteLength, mesh.outlines)
  const p = gl.getAttribLocation(program, 'p')
  gl.vertexAttribPointer(p, 4, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(p)
  gl.enable(gl.DEPTH_TEST)
  gl.uniform3fv(gl.getUniformLocation(program, 'eye'), scene.camera.position)
  const view = gl.getUniformLocation(program, 'view'),
    alpha = gl.getUniformLocation(program, 'opacity'),
    layers = gl.getUniformLocation(program, 'layers'),
    picking = gl.getUniformLocation(program, 'picking')
  const paint = (pick: boolean) => {
    gl.uniform1i(picking, Number(pick))
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, mesh.terrain.length / 4)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArrays(gl.POINTS, mesh.terrain.length / 4, mesh.outlines.length / 4)
    gl.disable(gl.BLEND)
  }
  return {
    draw(bearing: number, pitch: number, fov: number, opacity: number, showOpenings: boolean, showField: boolean) {
      const rad = Math.PI / 180
      gl.uniform4f(view, bearing * rad, pitch * rad, 1 / Math.tan((fov * rad) / 2), canvas.width / canvas.height)
      gl.uniform1f(alpha, opacity)
      gl.viewport(0, 0, canvas.width, canvas.height)
      if (opacity === 1) gl.clearColor(0.73, 0.85, 0.94, 1)
      else gl.clearColor(0, 0, 0, 0)
      gl.uniform2f(layers, Number(showOpenings), Number(showField))
      paint(false)
    },
    // Draw layer ids with precisely the same depth test as the picture. A hidden point cannot win.
    pick(x: number, y: number) {
      const rect = canvas.getBoundingClientRect()
      const scale = canvas.width / rect.width
      const cx = (x - rect.left) * scale,
        cy = ((rect.bottom - y) * canvas.height) / rect.height
      const radius = Math.ceil(10 * scale)
      const left = Math.max(0, Math.floor(cx - radius)),
        bottom = Math.max(0, Math.floor(cy - radius))
      const w = Math.min(canvas.width - left, 2 * radius + 1),
        h = Math.min(canvas.height - bottom, 2 * radius + 1)
      const data = new Uint8Array(w * h * 4)
      paint(true)
      gl.readPixels(left, bottom, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
      paint(false)
      let best = radius * radius,
        label = 'No visible outline here'
      for (let i = 0; i < w * h; i++) {
        const d = (left + (i % w) - cx) ** 2 + (bottom + Math.floor(i / w) - cy) ** 2
        if (d < best && data[4 * i + 1] > 220 && data[4 * i + 2] < 32) {
          best = d
          label = data[4 * i] > 128 ? 'Field area' : 'Opening'
        }
      }
      return label
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
/** DOM island used unchanged in Safari/Chrome and the bundled phone WebView. */
export function SceneView({
  scene,
  polygons,
  image,
  height,
}: {
  scene: Scene
  polygons: Rings
  image?: string
  height: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const engine = useRef<ReturnType<typeof renderer> | null>(null)
  const cam = scene.camera
  const [bearing, turn] = useState(cam.bearingDegrees)
  const [pitch, tilt] = useState(cam.pitchDegrees)
  const [fov, zoom] = useState(cam.verticalFovDegrees)
  const [opacity, fade] = useState(image ? 25 : 100)
  const [showOpenings, setOpenings] = useState(true)
  const [showField, setField] = useState(true)
  const [picked, pick] = useState('')
  const [ratio, size] = useState(1.55)
  const [error, fail] = useState('')
  useEffect(() => {
    try {
      engine.current = renderer(ref.current!, scene, polygons)
    } catch (e) {
      const frame = requestAnimationFrame(() => fail((e as Error).message))
      return () => cancelAnimationFrame(frame)
    }
    return () => {
      engine.current?.dispose()
      engine.current = null
    }
  }, [scene, polygons])
  useEffect(() => {
    const draw = () => engine.current?.draw(bearing, pitch, fov, opacity / 100, showOpenings, showField)
    draw()
    const frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [bearing, pitch, fov, opacity, ratio, scene, polygons, showOpenings, showField])
  if (error) return <p role="alert">{error}</p>
  const slider = (name: string, value: number, set: (n: number) => void, min: number, max: number, unit = '°') => (
    <label
      key={name}
      style={{ display: 'grid', gridTemplateColumns: '5em 1fr 4em', gap: 6, alignItems: 'center', height: 34 }}
    >
      {name}
      <input
        aria-label={name}
        style={{ width: '100%', minWidth: 0, accentColor: '#0d9488' }}
        type="range"
        min={min}
        max={max}
        step={0.1}
        value={value}
        onChange={(e) => {
          pick('')
          set(Number(e.target.value))
        }}
      />
      <span style={{ textAlign: 'right' }}>
        {+value.toFixed(1)}
        {unit}
      </span>
    </label>
  )
  return (
    <div
      style={{ fontFamily: 'system-ui', fontSize: 13, colorScheme: 'light dark', fontVariantNumeric: 'tabular-nums' }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: height * ratio,
          aspectRatio: String(ratio),
          margin: '0 auto',
          overflow: 'hidden',
          borderRadius: 10,
        }}
      >
        {image && (
          <img
            src={image}
            alt="Alignment reference"
            style={{ width: '100%', height: '100%' }}
            onError={() => fail('Cannot open this photo.')}
            onLoad={(e) => size(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          />
        )}
        <canvas
          ref={ref}
          width={Math.round(Math.min(1, ratio) * 1024)}
          height={Math.round(Math.min(1, 1 / ratio) * 1024)}
          aria-label="Terrain and polygon preview"
          onClick={(event) => pick(engine.current?.pick(event.clientX, event.clientY) ?? '')}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 20, fontSize: 12, paddingTop: 6 }}>
        <label>
          <input
            type="checkbox"
            checked={showOpenings}
            onChange={(e) => {
              pick('')
              setOpenings(e.target.checked)
            }}
          />
          <b style={{ color: '#d99510' }}>●</b> Openings
        </label>
        <label>
          <input
            type="checkbox"
            checked={showField}
            onChange={(e) => {
              pick('')
              setField(e.target.checked)
            }}
          />
          <b style={{ color: '#06afcd' }}>●</b> Field areas
        </label>
      </div>
      <div role="status" style={{ fontSize: 12, textAlign: 'center', padding: 4 }}>
        {picked || 'Tap a visible outline to identify it.'}
      </div>
      {slider('Bearing', bearing, turn, -360, 360)}
      {slider('Pitch', pitch, tilt, -90, 90)}
      {slider('Vert. FOV', fov, zoom, 1, 179)}
      {image && slider('Terrain', opacity, fade, 0, 100, '%')}
    </div>
  )
}
