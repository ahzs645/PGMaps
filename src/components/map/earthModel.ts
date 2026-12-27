import * as THREE from 'three'
import * as MapLibreGL from 'maplibre-gl'
import type { Place } from '@/lib/earth/document'
import { assetPath, imageBlob } from '@/lib/earth/archive'

const rad = Math.PI / 180
const radius = 6371008.8
/** Three's Y-up coordinates are east, up, south. MapLibre uses normalized Mercator or a unit sphere. */
function localMatrix(model: NonNullable<Place['model']>, altitude: number, globe: boolean) {
  const m = new THREE.Matrix4()
  if (globe) {
    const [lon, lat] = model.center.map((v) => v * rad)
    m.makeRotationY(lon)
      .multiply(new THREE.Matrix4().makeRotationX(-lat))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, 1 + altitude / radius))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
      .scale(new THREE.Vector3().setScalar(1 / radius))
  } else {
    const point = MapLibreGL.MercatorCoordinate.fromLngLat(model.center, altitude)
    const unit = point.meterInMercatorCoordinateUnits()
    m.makeTranslation(point.x, point.y, point.z)
      .scale(new THREE.Vector3(unit, -unit, unit))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  }
  m.multiply(new THREE.Matrix4().makeRotationY(-model.heading * rad))
    .multiply(new THREE.Matrix4().makeRotationX(-model.tilt * rad))
    .multiply(new THREE.Matrix4().makeRotationZ(model.roll * rad))
  return m.scale(new THREE.Vector3(model.scale[0], model.scale[2], model.scale[1]))
}

async function readModel(place: Place, urls: string[]) {
  const path = place.asset!
  const bytes = place.archive.files.get(path)
  if (!bytes || bytes.length > 16 * 1024 * 1024) throw Error('Missing model or model exceeds 16 MiB.')
  const manager = new THREE.LoadingManager()
  const glb = /\.glb$/i.test(path)
  manager.setURLModifier((href) => {
    // GLTFLoader generates blob URLs for textures held in binary buffer views.
    if (glb && href.startsWith('blob:')) return href
    const resolved = assetPath(path, href)
    const blob = resolved && imageBlob(place.archive.files.get(resolved))
    if (!blob) throw Error('Only raster textures in the same KMZ can be loaded.')
    const url = URL.createObjectURL(blob)
    urls.push(url)
    return url
  })
  if (glb) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a)
      throw Error('Expected binary glTF.')
    const asset = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))))
    if ([...(asset.buffers ?? []), ...(asset.images ?? [])].some((item) => item.uri !== undefined))
      throw Error('Use a self-contained GLB.')
    return (await new GLTFLoader(manager).parseAsync(new Uint8Array(bytes).buffer, '')).scene
  }
  if (!/\.dae$/i.test(path)) throw Error('Choose COLLADA or binary glTF.')
  const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js')
  const text = new TextDecoder().decode(bytes)
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('Unsafe model XML.')
  const result = new ColladaLoader(manager).parse(text, '')
  if (!result) throw Error('Invalid COLLADA model.')
  return result.scene
}

export function mountModel(map: MapLibreGL.Map, place: Place, report: (message: string) => void) {
  const id = 'earth-model-' + place.id
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const urls: string[] = []
  const model = place.model!
  let removed = false
  let renderer: THREE.WebGLRenderer | undefined
  const sun = new THREE.DirectionalLight(0xffffff, 2)
  sun.position.set(1, 3, 2)
  scene.add(new THREE.AmbientLight(0xffffff, 1.6), sun)
  function dispose() {
    renderer?.dispose()
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
        o.geometry.dispose()
        for (const material of [o.material].flat()) {
          for (const texture of Object.values(material)) if (texture instanceof THREE.Texture) texture.dispose()
          material.dispose()
        }
      }
    })
    urls.forEach((url) => URL.revokeObjectURL(url))
  }
  void readModel(place, urls)
    .then((object) => {
      scene.add(object)
      if (removed) {
        dispose()
        return
      }
      map.addLayer({
        id,
        type: 'custom',
        renderingMode: '3d',
        onAdd(_, gl) {
          renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl })
          renderer.autoClear = false
        },
        render(_, args) {
          if (!renderer) return
          const ground = map.queryTerrainElevation(model.center) ?? 0
          const height =
            model.mode === 'absolute'
              ? model.altitude
              : model.mode === 'relativeToGround'
                ? ground + model.altitude
                : ground
          const projection = args.defaultProjectionData
          const globe = projection.projectionTransition > 0
          camera.projectionMatrix.fromArray(projection.mainMatrix).multiply(localMatrix(model, height, globe))
          if (globe && projection.projectionTransition < 1) {
            const flat = new THREE.Matrix4()
              .fromArray(projection.fallbackMatrix)
              .multiply(localMatrix(model, height, false))
            const values = camera.projectionMatrix.elements
            values.forEach((v, i) => {
              values[i] = THREE.MathUtils.lerp(flat.elements[i], v, projection.projectionTransition)
            })
          }
          renderer.resetState()
          renderer.render(scene, camera)
        },
        onRemove: dispose,
      })
      map.triggerRepaint()
    })
    .catch((e) => {
      dispose()
      if (!removed) report(`${place.name} was preserved but could not be drawn. ${e instanceof Error ? e.message : ''}`)
    })
  return () => {
    removed = true
    if (map.getLayer(id)) map.removeLayer(id)
  }
}
