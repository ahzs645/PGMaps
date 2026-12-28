import { useEffect, useRef, useMemo, useState } from 'react'
import type { LngLat } from '@/lib/geo/mapSketch'
import {
  atEye,
  eyeAt,
  type Eye,
  groundFromPixel,
  initialAlignment,
  pixelFromGround,
  toGround,
  type Alignment,
} from '@/lib/fieldNotes/alignment'
import { radialRadiusSquared, maxRadial } from '@/lib/fieldNotes/lens'
import { TerrainPlan } from './TerrainPlan'
import type { Match, Suggestion } from './matchTypes'
import { PHOTO_LINE_FADE } from '@/lib/fieldNotes/photoLines'
import { localRings, terrainMesh, type Scene, type Rings } from '@/lib/fieldNotes/scene'

const actions = { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' } as const
const btn = {
  padding: '7px 10px',
  border: '1px solid #8799a950',
  color: 'inherit',
  font: 'inherit',
  cursor: 'pointer',
  minHeight: 36,
  borderRadius: 8,
  background: '#538a9a20',
} as const
const vertex = `
attribute vec4 p;
uniform vec3 eye;
uniform vec4 view;
uniform float roll;
uniform float radial;
varying mediump vec4 shade;
uniform float opacity;
uniform vec2 layers;
uniform bool picking;
void main(){
 vec3 d=p.xyz-eye;
 float horizontal=d.x*sin(view.x)+d.y*cos(view.x);
 float forward=horizontal*cos(view.y)+d.z*sin(view.y);
 vec2 screen=vec2(d.x*cos(view.x)-d.y*sin(view.x),d.z*cos(view.y)-horizontal*sin(view.y));
 screen=mat2(cos(roll),-sin(roll),sin(roll),cos(roll))*screen;
 float rr=dot(screen,screen)*view.z*view.z/(max(forward*forward,0.0001)*(1.+view.w*view.w));
 screen*=1.+radial*min(rr,${radialRadiusSquared});
 screen.x/=view.w;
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
    rotation = gl.getUniformLocation(program, 'roll'),
    distortion = gl.getUniformLocation(program, 'radial'),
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
    draw(
      bearing: number,
      pitch: number,
      roll: number,
      fov: number,
      radial: number,
      opacity: number,
      showOpenings: boolean,
      showField: boolean,
    ) {
      const rad = Math.PI / 180
      gl.uniform4f(view, bearing * rad, pitch * rad, 1 / Math.tan((fov * rad) / 2), canvas.width / canvas.height)
      gl.uniform1f(rotation, roll * rad)
      gl.uniform1f(distortion, radial)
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
  saved,
  onSave,
  match,
  onLocate,
  centre,
  capture,
  scene: base,
  polygons,
  image,
  height,
}: {
  capture?: import('@/lib/fieldNotes/alignment').Capture
  centre?: LngLat
  saved?: Alignment
  onSave?: (view: Alignment) => void
  match?: Match
  onLocate?: (location: LngLat) => void
  scene: Scene
  polygons: Rings
  image?: string
  height: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const engine = useRef<ReturnType<typeof renderer> | null>(null)
  const initial = initialAlignment(base, !!image, saved)
  const gps = capture?.point && eyeAt(base, capture.point)
  const air =
    capture?.point && capture.altitude !== undefined ? eyeAt(base, capture.point, capture.altitude) : undefined
  const restored = saved === initial
  const gpsLabel = capture?.fixAccuracyM ? 'Field GPS · ±' + Math.ceil(capture.fixAccuracyM) + ' m' : 'Photo GPS'
  const [needsPosition, requirePosition] = useState(!!capture?.point && !gps && !restored)
  const [cameraOptions, showCameraOptions] = useState(needsPosition)
  const [eye, move] = useState<Eye | undefined>(restored ? initial.eye : gps)
  const scene = useMemo(() => atEye(base, eye), [base, eye])
  function choosePosition(position?: Eye) {
    stop()
    pick('')
    choose(undefined)
    requirePosition(false)
    move(position)
  }
  const photo = useRef<HTMLImageElement>(null)
  const running = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<number>()
  const [note, report] = useState('')
  const [suggestion, offer] = useState<Suggestion>()
  const [bearing, turn] = useState(restored ? initial.bearing : (capture?.heading ?? initial.bearing))
  const [pitch, tilt] = useState(initial.pitch)
  const [roll, rotate] = useState(initial.roll)
  const [fov, zoom] = useState(restored ? initial.fov : (capture?.fov ?? initial.fov))
  const [radial, bend] = useState(initial.radial ?? 0)
  const [radius, setRadius] = useState<250 | 1000>()
  const [opacity, fade] = useState(initial.opacity)
  const [showOpenings, setOpenings] = useState(initial.openings)
  const [showField, setField] = useState(initial.field)
  const [point, choose] = useState<LngLat>()
  const [map, showMap] = useState(false)
  const view: Alignment = {
    grid: initial.grid,
    eye,
    bearing,
    pitch,
    roll,
    fov,
    radial: radial || undefined,
    opacity,
    openings: showOpenings,
    field: showField,
  }
  const [picked, pick] = useState('')
  const [ratio, size] = useState(1.55)
  const fromMap = centre && localRings(scene, [[centre]])[0][0]
  const grid = scene.terrain
  const inGrid =
    fromMap &&
    fromMap[0] >= grid.west &&
    fromMap[1] >= grid.south &&
    fromMap[0] <= grid.west + grid.spacing * (grid.columns - 1) &&
    fromMap[1] <= grid.south + grid.spacing * (grid.rows - 1)
  const marker = point && pixelFromGround(scene, view, ratio, point)
  const geo = point && toGround(scene, ...point)
  useEffect(() => () => running.current?.abort(), [])
  function stop() {
    running.current?.abort()
    running.current = null
    setProgress(undefined)
    offer(undefined)
    report('')
  }
  async function search(calibrate = false) {
    if (!photo.current?.naturalWidth || !match) return
    stop()
    const job = new AbortController()
    running.current = job
    setProgress(0)
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1050 / photo.current.naturalWidth, 1600 / photo.current.naturalHeight)
      const width = (canvas.width = Math.round(photo.current.naturalWidth * scale))
      const height = (canvas.height = Math.round(photo.current.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('Cannot read this photo.')
      ctx.drawImage(photo.current, 0, 0, width, height)
      const result = await match(
        {
          scene,
          calibrate,
          fov,
          radial,
          radius,
          pixels: { width, height, data: ctx.getImageData(0, 0, width, height).data },
        },
        job.signal,
        (v) => {
          if (!job.signal.aborted) setProgress(v)
        },
      )
      if (!job.signal.aborted) offer(result)
    } catch (e) {
      if (!job.signal.aborted) report((e as Error).message)
    } finally {
      if (running.current === job) {
        setProgress(undefined)
        running.current = null
      }
    }
  }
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
    const draw = () => engine.current?.draw(bearing, pitch, roll, fov, radial, opacity / 100, showOpenings, showField)
    draw()
    const frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [bearing, pitch, roll, fov, radial, opacity, ratio, scene, polygons, showOpenings, showField])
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
          stop()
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
            ref={photo}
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
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            const hit = groundFromPixel(scene, view, ratio, [
              (event.clientX - rect.left) / rect.width,
              (event.clientY - rect.top) / rect.height,
            ])
            const layer = engine.current?.pick(event.clientX, event.clientY)
            choose(hit)
            if (hit) showMap(true)
            pick(!hit ? 'No known ground here.' : layer === 'No visible outline here' ? 'Terrain' : (layer ?? ''))
          }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />
        {marker && (
          <span
            aria-label="Selected ground"
            style={{
              position: 'absolute',
              left: marker[0] * 100 + '%',
              top: marker[1] * 100 + '%',
              width: 14,
              height: 14,
              transform: 'translate(-50%,-50%)',
              borderRadius: '50%',
              border: '2px solid white',
              background: '#d7255b',
              pointerEvents: 'none',
            }}
          />
        )}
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
        {picked || 'Tap the terrain to locate a point on the map.'}
        {geo && (
          <div>
            {geo[1].toFixed(5)}, {geo[0].toFixed(5)} ·{' '}
            {marker ? 'Estimated ground' : 'Hidden, outside the frame or missing terrain'}
          </div>
        )}
      </div>
      <div style={actions}>
        <button type="button" style={btn} onClick={() => showMap(!map)}>
          {map ? 'Hide map' : 'Terrain map'}
        </button>
        {image && fromMap && (
          <button
            type="button"
            style={btn}
            onClick={() => {
              if (!inGrid) {
                pick('Map centre falls outside this terrain.')
                choose(undefined)
                return
              }
              choose(fromMap)
              pick('Map centre')
              showMap(true)
            }}
          >
            Find map centre
          </button>
        )}
        {onLocate && geo && Math.abs(geo[0]) <= 180 && Math.abs(geo[1]) < 85 && (
          <button type="button" style={btn} onClick={() => onLocate(geo)}>
            Show on map
          </button>
        )}
        {image && match && !needsPosition && progress === undefined && !suggestion && (
          <button type="button" style={btn} onClick={() => void search(true)}>
            Calibrate camera
          </button>
        )}
        {image && match && !needsPosition && !suggestion && (
          <button type="button" style={btn} onClick={() => (progress !== undefined ? stop() : void search())}>
            {progress === undefined ? 'Match skyline' : 'Cancel · ' + Math.round(progress * 100) + '%'}
          </button>
        )}
        {image &&
          progress === undefined &&
          !suggestion &&
          (eye !== initial.eye ||
            bearing !== initial.bearing ||
            pitch !== initial.pitch ||
            roll !== initial.roll ||
            fov !== initial.fov ||
            radial !== (initial.radial ?? 0) ||
            opacity !== initial.opacity ||
            showField !== initial.field ||
            showOpenings !== initial.openings) && (
            <button
              type="button"
              style={btn}
              onClick={() => {
                stop()
                pick('')
                move(initial.eye)
                turn(initial.bearing)
                tilt(initial.pitch)
                rotate(initial.roll)
                zoom(initial.fov)
                bend(initial.radial ?? 0)
                fade(initial.opacity)
                setField(initial.field)
                setOpenings(initial.openings)
              }}
            >
              {saved?.grid === initial.grid ? 'Restore saved' : 'Reset camera'}
            </button>
          )}
        {image && onSave && !needsPosition && !suggestion && progress === undefined && (
          <button
            type="button"
            style={{ ...btn, background: '#0f766e', color: 'white' }}
            onClick={() => {
              stop()
              onSave(view)
              report('Alignment attached. Save the note to keep it.')
            }}
          >
            Keep alignment
          </button>
        )}
      </div>
      {image && match && (
        <div style={{ margin: '6px 0' }}>
          <button
            type="button"
            style={btn}
            aria-expanded={cameraOptions}
            onClick={() => showCameraOptions(!cameraOptions)}
          >
            Camera ·{' '}
            {eye
              ? gps && Math.hypot(eye[0] - gps[0], eye[1] - gps[1]) < 0.1
                ? gpsLabel
                : 'Adjusted position'
              : 'Scene position'}{' '}
            · {+fov.toFixed(2)}° vertical {radial !== 0 ? ' · ' + (radial * 100).toFixed(1) + '% radial' : ''}
            {cameraOptions ? ' ▴' : ' ▾'}
          </button>
          {cameraOptions && (
            <>
              <div style={{ textAlign: 'center', marginTop: 8 }}>Camera search radius</div>
              <div style={actions}>
                {([undefined, 250, 1000] as const).map((limit) => (
                  <button
                    type="button"
                    style={{ ...btn, ...(radius === limit ? { background: '#0f766e', color: 'white' } : {}) }}
                    key={String(limit)}
                    aria-pressed={radius === limit}
                    onClick={() => {
                      stop()
                      setRadius(limit)
                    }}
                  >
                    {limit === undefined ? 'Nearby' : limit === 250 ? '250 m' : '1 km'}
                  </button>
                ))}
              </div>
              <div style={{ marginBlock: 6 }}>
                Wider searches sample more positions and take longer. Radial correction adjusts the edges of the
                overlay.
              </div>
              {slider('Radial', radial * 100, (n) => bend(n / 100), -maxRadial * 100, maxRadial * 100, '%')}
              <button
                type="button"
                style={btn}
                onClick={() => {
                  stop()
                  bend(0)
                }}
              >
                Reset distortion
              </button>
              <p>
                Calibrate camera tests nearby positions and lens angles against the skyline. Match skyline keeps the
                position and lens fixed. Check landmarks before saving.
              </p>
              <div style={actions}>
                <button type="button" style={btn} onClick={() => choosePosition()}>
                  Scene position
                </button>
                {gps && (
                  <button type="button" style={btn} onClick={() => choosePosition(gps)}>
                    {gpsLabel}
                  </button>
                )}
                {air && (
                  <button type="button" style={btn} onClick={() => choosePosition(air)}>
                    Use GPS altitude · {Math.round(air[2])} m
                  </button>
                )}
                {centre && eyeAt(base, centre) && (
                  <button type="button" style={btn} onClick={() => choosePosition(eyeAt(base, centre))}>
                    Camera at map centre
                  </button>
                )}
                {capture?.fov && (
                  <button
                    type="button"
                    style={btn}
                    onClick={() => {
                      stop()
                      zoom(capture.fov!)
                    }}
                  >
                    Use photo lens
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {image && needsPosition && (
        <p role="status">
          This GPS fix falls outside known terrain. Load terrain around the photo or choose a camera position above.
        </p>
      )}
      {saved && !restored && (
        <p>The saved camera does not fit this terrain. Choose a viewpoint or reopen the original grid.</p>
      )}
      {note && <p role="status">{note}</p>}
      {suggestion && (
        <div
          role="status"
          style={{ padding: 12, marginBlock: 10, background: '#538a9a12', borderRadius: 12, lineHeight: 1.45 }}
        >
          <strong>
            Heading {suggestion.bearing.toFixed(1)}°
            {suggestion.fov !== undefined && ' · Vertical lens angle ' + suggestion.fov.toFixed(1) + '°'}
          </strong>
          {suggestion.radial !== undefined && suggestion.radial !== radial && (
            <div>Radial correction · {(suggestion.radial * 100).toFixed(1)}%</div>
          )}
          {suggestion.fov !== undefined && (
            <div>
              {suggestion.eye
                ? 'Proposed move · ' +
                  Math.round(
                    Math.hypot(
                      suggestion.eye[0] - scene.camera.position[0],
                      suggestion.eye[1] - scene.camera.position[1],
                    ),
                  ) +
                  ' m'
                : 'Camera position unchanged'}
            </div>
          )}
          <div>
            {Math.round(100 * suggestion.agreement)}% skyline agreement · {suggestion.columns} matching columns
          </div>
          <div style={{ marginBlock: 8 }}>Preview and check landmarks before saving.</div>
          <div style={actions}>
            <button
              type="button"
              style={{ ...btn, background: '#0f766e', color: 'white' }}
              onClick={() => {
                if (suggestion.eye) move(suggestion.eye)
                if (suggestion.fov) zoom(suggestion.fov)
                if (suggestion.radial !== undefined) bend(suggestion.radial)
                turn(suggestion.bearing)
                rotate(suggestion.roll)
                tilt(suggestion.pitch)
                stop()
                pick('')
                report('Preview only. Check the terrain against the photo.')
              }}
            >
              Preview match
            </button>
            <button type="button" style={btn} onClick={stop}>
              Dismiss suggestion
            </button>
          </div>
        </div>
      )}
      {map && (
        <>
          <TerrainPlan
            scene={scene}
            polygons={polygons}
            view={view}
            ratio={ratio}
            point={point}
            choose={(p) => {
              choose(p)
              pick('Map point')
            }}
          />
          <div style={{ textAlign: 'center' }}>
            Tap the map to locate a point in the photo. Blue marks the camera. Terrain estimates exclude trees.
          </div>
        </>
      )}
      {slider('Bearing', bearing, turn, -360, 360)}
      {slider('Pitch', pitch, tilt, -90, 90)}
      {slider('Roll', roll, rotate, -180, 180)}
      {slider('Vert. FOV', fov, zoom, 1, 179)}
      {image && slider('Terrain', opacity, fade, 0, 100, '%')}
    </div>
  )
}
