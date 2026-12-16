import { silhouetteFor } from './forestSimulation'
import { isBroadleaf, type TreeInstance } from './treeModel'
import { branchFragment, branchVertex, link, vertexShader } from './treeShaders'
import {
  detailLevel,
  meshCoverage,
  inView,
  projectionEye,
  treeForm,
  type DetailSource,
  type TreeLibrary,
  type TreeMesh,
} from './treeDetail'

export type DetailStand = {
  trees: TreeInstance[]
  offsets: Float32Array
  tints: Float32Array
}

type Batch = {
  vao: WebGLVertexArrayObject
  instances: WebGLBuffer
  data: Float32Array
  used: number
  indices: number
  broad: boolean
}

const baseStride = 8
// Keep GPU allocations local to a MapLibre context. The decoded mesh library is shared.
export function createBranchRenderer(
  gl: WebGL2RenderingContext,
  library: TreeLibrary,
  source: DetailSource,
  profiles = false,
) {
  const stride = baseStride + (profiles ? 32 : 0)
  const program = link(gl, vertexShader(branchVertex, profiles), branchFragment)
  const matrixLocation = gl.getUniformLocation(program, 'matrix')
  const unitLocation = gl.getUniformLocation(program, 'unit')
  const textureLocation = gl.getUniformLocation(program, 'foliage')
  const buffers: WebGLBuffer[] = []
  const batches = new Map<TreeMesh, Batch>()
  const textures = new Map<Uint8Array, WebGLTexture>()
  function texture(broad: boolean) {
    const pixels = broad ? library.broad : library.needle
    let t = textures.get(pixels)
    if (!t) {
      t = gl.createTexture()!
      textures.set(pixels, t)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 128, 128, 0, gl.RED, gl.UNSIGNED_BYTE, pixels)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    return t
  }
  function buffer(target: number) {
    const b = gl.createBuffer()!
    buffers.push(b)
    gl.bindBuffer(target, b)
    return b
  }
  function createBatch(mesh: TreeMesh, broad: boolean) {
    const vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)
    buffer(gl.ARRAY_BUFFER)
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW)
    // Packed local position, normal, colour and leaf UV/flag, followed by the instance attributes.
    for (const [i, type, offset] of [
      [0, gl.SHORT, 0],
      [1, gl.BYTE, 6],
      [2, gl.UNSIGNED_BYTE, 9],
      [3, gl.UNSIGNED_BYTE, 12],
    ]) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 3, type, true, 16, offset)
    }
    buffer(gl.ELEMENT_ARRAY_BUFFER)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW)
    const instances = buffer(gl.ARRAY_BUFFER)
    for (const [i, n, offset] of [
      [4, 3, 0],
      [5, 4, 12],
      [6, 1, 28],
      ...Array.from({ length: profiles ? 8 : 0 }, (_, i) => [7 + i, 4, baseStride * 4 + i * 16]),
    ]) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, offset)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
    const batch = { vao, instances, data: new Float32Array(64 * stride), used: 0, indices: mesh.indices.length, broad }
    batches.set(mesh, batch)
    return batch
  }
  const counts = [0, 0, 0]
  let coverage = new Float32Array(0)
  function draw(
    stand: DetailStand,
    m: Float32Array,
    unit: number,
    station: [number, number] | null,
    gap: Float32Array,
  ) {
    const { trees, offsets, tints } = stand
    const eye = station ?? projectionEye(m)
    const radius = 190 * unit
    // Bound x/w and y/w together. In particular don't cull a visible crown just because its base is off screen.
    const clipScale =
      Math.hypot(m[3], m[7], m[11]) + Math.max(Math.hypot(m[0], m[4], m[8]), Math.hypot(m[1], m[5], m[9]))
    if (coverage.length !== trees.length) coverage = new Float32Array(trees.length)
    coverage.fill(1)
    counts.fill(0)
    for (const b of batches.values()) b.used = 0
    for (let i = 0; i < trees.length; i++) {
      if (!eye) continue
      const x = offsets[3 * i],
        y = offsets[3 * i + 1],
        z = offsets[3 * i + 2]
      const dx = x - eye[0],
        dy = y - eye[1],
        d2 = dx * dx + dy * dy
      if (d2 >= radius * radius) continue
      const t = trees[i],
        h = t.heightMeters,
        w = h * t.slenderness
      const half = (h * unit) / 2
      if (!inView(m, x, y, z + half, clipScale * (half + w * unit))) continue
      const horizontal = Math.sqrt(d2)
      if (
        gap[2] > 0 &&
        horizontal <= unit * gap[2] &&
        horizontal >= 0.5 * unit &&
        dx * gap[0] + dy * gap[1] > gap[3] * horizontal
      )
        continue
      // Forestry supplies the road station. For a free camera also measure height above the crown.
      const dz = eye.length === 3 ? Math.max(0, eye[2] - z - 2 * half, z - eye[2]) : 0
      const distance = Math.sqrt(d2 + dz * dz) / unit
      const level = detailLevel(distance)
      if (level < 0) continue
      const form = treeForm(t, source)
      const mesh = library.models[form][level]
      const batch = batches.get(mesh) ?? createBatch(mesh, form !== 'snag' && isBroadleaf(silhouetteFor(form)))
      if (batch.used === batch.data.length) {
        const bigger = new Float32Array(batch.data.length * 2)
        bigger.set(batch.data)
        batch.data = bigger
      }
      const p = batch.used,
        values = batch.data
      const rotation = t.variant * 2.39996 + t.tone * 6.28318
      values[p] = x
      values[p + 1] = y
      values[p + 2] = z
      values[p + 3] = form === 'snag' ? Math.min(h * 0.088, w) : w
      values[p + 4] = h
      values[p + 5] = Math.cos(rotation)
      values[p + 6] = Math.sin(rotation)
      values[p + 7] = meshCoverage(distance)
      if (profiles) {
        if (t.profile && form !== 'snag') {
          values.set(t.profile.reach, p + baseStride)
          values.set(t.profile.branches, p + baseStride + 8)
        } else values.fill(1, p + baseStride, p + stride)
      }
      batch.used += stride
      counts[level]++
      coverage[i] = 1 - values[p + 7]
    }
    if (counts.some(Boolean)) {
      gl.useProgram(program)
      gl.uniformMatrix4fv(matrixLocation, false, m)
      gl.uniform1f(unitLocation, unit)
      gl.activeTexture(gl.TEXTURE0)
      gl.uniform1i(textureLocation, 0)
      for (const batch of batches.values()) {
        if (!batch.used) continue
        gl.bindTexture(gl.TEXTURE_2D, texture(batch.broad))
        gl.bindVertexArray(batch.vao)
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.instances)
        gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.used), gl.DYNAMIC_DRAW)
        gl.drawElementsInstanced(gl.TRIANGLES, batch.indices, gl.UNSIGNED_SHORT, 0, batch.used / stride)
      }
      gl.bindVertexArray(null)
      gl.bindBuffer(gl.ARRAY_BUFFER, null)
    }
    // Avoid resending the full stand on stationary frames or when only the branch level changes.
    let changed = false
    for (let i = 0; i < trees.length; i++) {
      const alpha = i * 4 + 3
      if (tints[alpha] === coverage[i]) continue
      tints[alpha] = coverage[i]
      changed = true
    }
    return changed
  }
  return {
    draw,
    counts,
    dispose() {
      for (const b of batches.values()) gl.deleteVertexArray(b.vao)
      for (const t of textures.values()) gl.deleteTexture(t)
      for (const b of buffers) gl.deleteBuffer(b)
      gl.deleteProgram(program)
    },
  }
}
