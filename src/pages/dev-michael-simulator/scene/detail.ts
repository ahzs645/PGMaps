import * as T from 'three'

// Keep the complete arrays for the live scene. PGMaps' WebGL view draws a
// moving window of detail around the camera, including objects casting onto it.
export function visibleInstances(mesh: T.InstancedMesh, range: number) {
  const source = mesh.instanceMatrix
  const packed = new T.InstancedBufferAttribute(new Float32Array(source.array.length), 16)
  packed.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.userData.all = source.array
  mesh.instanceMatrix = packed
  return (eye: T.Vector3, direction: T.Vector3, economy: boolean, reach = 1) => {
    const r = range * (economy ? 0.69 : 1) * reach
    const min = (mesh.userData.minimum ?? 0) * (economy ? 0.69 : 1)
    let count = 0
    for (let i = 0; i < source.array.length; i += 16) {
      const dx = source.array[i + 12] - eye.x
      const dz = source.array[i + 14] - eye.z
      const squared = dx * dx + dz * dz
      if (squared > r * r || squared <= min * min || direction.x * dx + direction.z * dz < -12) continue
      for (let j = 0; j < 16; j++) packed.array[count * 16 + j] = source.array[i + j]
      count++
    }
    mesh.count = count
    packed.clearUpdateRanges()
    if (count) {
      packed.addUpdateRange(0, count * 16)
      packed.needsUpdate = true
    }
  }
}

export function detailWindow(parent: T.Group) {
  const draws: Array<ReturnType<typeof visibleInstances>> = []
  const strips: T.Mesh[] = []
  parent.traverse((mesh) => {
    if (mesh instanceof T.InstancedMesh) {
      const distance = mesh.userData.distance
      if (distance) draws.push(visibleInstances(mesh, distance))
    }
    if (mesh instanceof T.Mesh && mesh.userData.rows) strips.push(mesh)
  })
  const previous = new T.Vector3(0, -1e5, 0)
  const looking = new T.Vector3()
  const lastDirection = new T.Vector3()
  return (camera: T.Camera, economy: boolean) => {
    const eye = camera.position
    camera.getWorldDirection(looking)
    if (previous.distanceToSquared(eye) < 1 && lastDirection.dot(looking) > 0.992) return
    previous.copy(eye)
    lastDirection.copy(looking)
    // From the height of a drone the end of the window would show.
    const ground = strips[0]?.userData.height as ((x: number, s: number) => number) | undefined
    const up = ground ? Math.max(0, eye.y - ground(eye.x, -eye.z) - 4) : 0
    for (const draw of draws) draw(eye, looking, economy, 1 + Math.min(1.6, up / 20))
    for (const mesh of strips) {
      const { rows, step } = mesh.userData as { rows: number[]; step: number }
      // Adjacent stations are joined by one contiguous range of indices.
      // Don't clip the opposite side of a curve in the distant view.
      const behind = (looking.z < -0.74 ? 62 : looking.z < -0.2 ? 120 : 310) + up * 40
      const ahead = (looking.z > 0.74 ? 62 : looking.z > 0.2 ? 120 : 310) + up * 40
      const start = Math.max(0, rows.findIndex((row) => row > -eye.z - behind) - 1)
      const end = rows.findIndex((row) => row > -eye.z + ahead)
      mesh.geometry.setDrawRange(start * step, ((end < 0 ? rows.length - 1 : end) - start) * step)
    }
  }
}

let software: boolean | undefined
export function softwareGraphics() {
  if (software !== undefined) return software
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return false
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  software = /SwiftShader|llvmpipe|software|Microsoft Basic Render|lavapipe/i.test(name)
  return software
}
