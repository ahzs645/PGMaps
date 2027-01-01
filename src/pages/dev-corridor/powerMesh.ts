import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PowerAssembly, PowerPiece, PowerStage } from '@pgmaps/geo-toolkit/calculations/power-assembly'

export const partStyle = {
  footing: { name: 'Footing pads', color: '#a49d93' },
  frame: { name: 'Frame members', color: '#d4e2ea' },
  bracing: { name: 'Braces', color: '#889fb3' },
  crossarm: { name: 'Crossarm members', color: '#eec585' },
  insulator: { name: 'Insulators', color: '#5fe2c3' },
  conductor: { name: 'Wire groups', color: '#f6a847' },
} satisfies Record<PowerStage, { name: string; color: string }>

const up = new Vector3(0, 1, 0)
// Cross sections and hardware are illustrative. Only the member axes come from
// the plan. The cable represents a whole group, with a width chosen for display.
function solid(piece: PowerPiece, weight: number) {
  const a = new Vector3(...piece.a)
  const b = new Vector3(...piece.b)
  const length = a.distanceTo(b)
  const center = a.clone().lerp(b, 0.5)
  let geometry: BufferGeometry
  switch (piece.shape) {
    case 'pad':
      geometry = new BoxGeometry(0.66, length, 0.66)
      break
    case 'disc':
      geometry = new CylinderGeometry(length * 0.27, length / 2, 0.16, 16)
      break
    case 'rod':
      geometry = new CylinderGeometry(0.085, 0.085, length, 10)
      break
    case 'cable':
      geometry = new CylinderGeometry(0.145, 0.145, length + 0.015, 10)
      break
    default: {
      const side = (piece.shape === 'brace' ? 0.105 : 0.225) * weight
      geometry = new BoxGeometry(side, length + 0.04, side)
    }
  }
  if (piece.shape !== 'disc') geometry.applyQuaternion(new Quaternion().setFromUnitVectors(up, b.sub(a).normalize()))
  geometry.translate(center.x, center.y, center.z)
  geometry.deleteAttribute('uv')
  return geometry
}

/** Batch by component and support so a single mesh can be selected or hidden.
 * Group each wire band independently of the number of curve subdivisions. */
export function makeSolidModel(plan: PowerAssembly, weight = 1) {
  const root = new Group()
  root.name = 'Transmission assembly'
  const batches = new Map<string, PowerPiece[]>()
  for (const piece of plan.pieces) {
    const key = [piece.index + 1, piece.role, piece.band == null ? piece.shape : piece.band + 1].join('-')
    if (!batches.has(key)) batches.set(key, [])
    batches.get(key)!.push(piece)
  }
  for (const [name, pieces] of batches) {
    const { role, index, band, shape } = pieces[0]
    const geometries = pieces.map((piece) => solid(piece, weight))
    const merged = mergeGeometries(geometries)
    for (const geometry of geometries) geometry.dispose()
    const material = new MeshStandardMaterial({
      color: shape === 'rod' ? '#a8bcc6' : partStyle[role].color,
      metalness: role === 'footing' || shape === 'disc' ? 0.03 : 0.25,
      roughness: shape === 'disc' ? 0.24 : 0.57,
    })
    const mesh = new Mesh(merged, material)
    mesh.name = name
    mesh.userData = { role, index, band, shape, segments: pieces.length }
    root.add(mesh)
  }
  root.userData = {
    units: 'm',
    up: 'Y',
    forward: '-Z',
    origin: plan.origin,
    bearing: plan.bearing,
    span: plan.span,
    rise: plan.rise,
    sockets: plan.sockets,
  }
  return root
}

export function disposeModel(root: Group) {
  for (const mesh of root.children) {
    if (mesh instanceof Mesh) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}

export async function exportAssembly(plan: PowerAssembly, visible: PowerStage[], metadata: Record<string, unknown>) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const root = makeSolidModel(plan)
  try {
    Object.assign(root.userData, metadata, { visible })
    for (const mesh of root.children) mesh.visible = visible.includes(mesh.userData.role)
    const data = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true })
    if (!(data instanceof ArrayBuffer)) throw new Error('Expected binary glTF')
    return new Blob([data], { type: 'model/gltf-binary' })
  } finally {
    disposeModel(root)
  }
}
