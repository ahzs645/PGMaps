/**
 * The same decoded TreeGen asset as in the landscape. Draw only on a
 * change of model, size or orbit. A catalogue inspection is local to it.
 */
import * as T from 'three'
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw, RotateCw } from 'lucide-react'
import { drylandKeys, drylandNames, type DrylandModel, type DrylandKey } from '@/lib/trees/dryland'
import { drylandGeometry, drylandMaterial } from '@/lib/trees/drylandMeshes'
import { useElementSize } from '@/hooks/useElementSize'
import { useRead } from '@/lib/state/web/hooks'
import { drylandBankAtom, drylandPathAtom } from '@/lib/trees/state/dryland'
import { ToolState } from '@/lib/state/web/ToolState'
import vegetation from '@/lib/trees/dryland.generated.json.gz?url'
import { Button } from './button'
import { StyledSelect } from './form-field'
import { SegmentedControl } from './segmented-control'

type Quality = 'detail' | 'simple' | 'solid'
const levels = [
  { value: 'detail', label: 'Near' },
  { value: 'simple', label: 'Far' },
  { value: 'solid', label: 'Live mesh' },
] as const
type Instance = {
  model: DrylandModel
  variant: number
  level: Quality
  angle: number
  pitch: number
  width: number
  height: number
}

function studio(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  const camera = new T.PerspectiveCamera(34, 1, 0.01, 500)
  const scene = new T.Scene()
  const sun = new T.DirectionalLight(0xffe4b6, 2.7)
  sun.position.set(-4, 7, 5)
  scene.add(sun, new T.HemisphereLight(0xe8f4ff, 0xe9c6a1, 1.97))
  const pivot = new T.Vector3()
  let mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> | null = null
  let last = ''
  const clear = () => {
    if (!mesh) return
    scene.remove(mesh)
    mesh.geometry.dispose()
    mesh.material.map?.dispose()
    mesh.material.dispose()
    mesh = null
  }
  return {
    draw({ model, variant, level, angle, pitch, width, height }: Instance) {
      if (!width || !height) return
      const key = [model.id, variant, level].join('/')
      if (key !== last || !mesh) {
        clear()
        const recipe = model.variants[variant]
        const g = drylandGeometry(recipe[level])
        const material =
          level === 'solid'
            ? new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide })
            : drylandMaterial(recipe)
        mesh = new T.Mesh(g, material)
        g.computeBoundingSphere()
        pivot.copy(g.boundingSphere!.center)
        scene.add(mesh)
        last = key
      }
      if (
        renderer.domElement.width !== Math.floor(width * renderer.getPixelRatio()) ||
        renderer.domElement.height !== Math.floor(height * renderer.getPixelRatio())
      )
        renderer.setSize(width, height, false)
      const radius = mesh.geometry.boundingSphere!.radius
      camera.aspect = width / height
      const distance = (radius * 3.68) / Math.min(1, camera.aspect)
      camera.near = distance / 25
      camera.far = distance * 3
      camera.updateProjectionMatrix()
      camera.position.setFromSphericalCoords(distance, pitch, angle).add(pivot)
      camera.lookAt(pivot)
      renderer.render(scene, camera)
    },
    dispose() {
      clear()
      renderer.dispose()
    },
  }
}

function Turntable({ model, variant, level }: { model: DrylandModel; variant: number; level: Quality }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const app = useRef<ReturnType<typeof studio> | null>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [angle, rotate] = useState(0.61)
  const [pitch, tilt] = useState(1.33)
  const [failed, fail] = useState(false)
  const { width, height } = useElementSize(canvas)
  const connect = useCallback((node: HTMLCanvasElement | null) => {
    canvas.current = node
    if (!node) return
    try {
      app.current = studio(node)
    } catch {
      fail(true)
      return
    }
    const lost = () => fail(true)
    node.addEventListener('webglcontextlost', lost)
    return () => {
      node.removeEventListener('webglcontextlost', lost)
      app.current?.dispose()
      app.current = null
      canvas.current = null
    }
  }, [])
  useEffect(() => {
    app.current?.draw({ model, variant, level, angle, pitch, width, height })
  }, [model, variant, level, angle, pitch, width, height])
  const track = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = drag.current
    if (p && e.pointerId === p.id) {
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y
      rotate((a) => a - dx * 0.016)
      tilt((a) => Math.min(2.7, Math.max(0.2, a - dy * 0.014)))
      p.x = e.clientX
      p.y = e.clientY
    }
  }
  return (
    <div className="relative overflow-hidden rounded-lg border bg-gradient-to-b from-stone-100 to-stone-300">
      {failed ? (
        <p role="status" className="bg-background p-3 text-sm">
          3D preview requires WebGL 2.
        </p>
      ) : (
        <>
          <canvas
            ref={connect}
            className="block h-44 w-full cursor-grab touch-none active:cursor-grabbing"
            aria-label={model.name + ' · Drag to rotate'}
            onPointerDown={(e) => {
              if (drag.current) return
              drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={track}
            onLostPointerCapture={() => {
              drag.current = null
            }}
          />
          <div className="absolute bottom-2 right-2 flex gap-1">
            <Button
              size="icon-sm"
              variant="secondary"
              aria-label="Rotate model left"
              onClick={() => rotate((a) => a - 0.55)}
            >
              <RotateCcw />
            </Button>
            <Button
              size="icon-sm"
              variant="secondary"
              aria-label="Rotate model right"
              onClick={() => rotate((a) => a + 0.55)}
            >
              <RotateCw />
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
function Inspector({ model }: { model: DrylandModel }) {
  const [variant, setVariant] = useState(0)
  const [level, changeLevel] = useState<Quality>('detail')
  const count = model.variants.length
  const recipe = model.variants[variant]
  return (
    <>
      <Turntable model={model} variant={variant} level={level} />
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="italic text-muted-foreground">{model.botanicalName}</span>
        <span>{model.height} m tall</span>
      </div>
      <SegmentedControl label="Model detail" value={level} options={[...levels]} onChange={changeLevel} />
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <div>
          {recipe[level].indices.length / 3} triangles · Seed {recipe.seed}
        </div>
        {count > 1 && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Previous seed"
              onClick={() => setVariant((variant + count - 1) % count)}
            >
              <ChevronLeft />
            </Button>
            <span>
              {variant + 1} / {count}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Next seed"
              onClick={() => setVariant((variant + 1) % count)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

export function DrylandInspector({
  selected,
  onChange,
}: {
  selected: DrylandKey
  onChange?: (key: DrylandKey) => void
}) {
  const { data, error, retry } = useRead(drylandBankAtom)
  return (
    <div className="grid min-w-0 gap-2">
      {onChange && (
        <StyledSelect
          aria-label="Inspect scenery model"
          value={selected}
          onValueChange={(v) => onChange(v as DrylandKey)}
          searchPlaceholder="Find a plant or rock"
        >
          {drylandKeys.map((k) => (
            <option key={k} value={k}>
              {drylandNames[k]}
            </option>
          ))}
        </StyledSelect>
      )}
      {data ? (
        <Inspector key={selected} model={data[selected]} />
      ) : error ? (
        <Button size="sm" variant="outline" onClick={retry}>
          Retry model preview
        </Button>
      ) : (
        <span role="status">Loading TreeGen models…</span>
      )}
    </div>
  )
}

const initial = [[drylandPathAtom, vegetation]] as const
/** A short-lived registry keeps these demo meshes out of a survey's state. */
export function CatalogueModel({ selected }: { selected: DrylandKey }) {
  return (
    <ToolState initialValues={initial}>
      <DrylandInspector selected={selected} />
    </ToolState>
  )
}
