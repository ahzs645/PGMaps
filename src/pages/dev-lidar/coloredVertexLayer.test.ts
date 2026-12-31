import type { CustomLayerInterface, Map } from 'maplibre-gl'
import { describe, expect, it, vi } from 'vitest'
import { coloredVertexLayer } from './coloredVertexLayer'

function context() {
  let id = 0
  const calls = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    FLOAT: 7,
    DEPTH_TEST: 8,
    LEQUAL: 9,
    BLEND: 10,
    CONSTANT_ALPHA: 14,
    ONE_MINUS_CONSTANT_ALPHA: 15,
    CULL_FACE: 11,
    TRIANGLES: 12,
    POINTS: 13,
    createShader: vi.fn(() => ({ id: ++id })),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    getShaderInfoLog: vi.fn(() => 'compile failed'),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => ({ id: ++id })),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getProgramInfoLog: vi.fn(() => 'link failed'),
    isContextLost: vi.fn(() => false),
    deleteProgram: vi.fn(),
    createVertexArray: vi.fn(() => ({ id: ++id })),
    createBuffer: vi.fn(() => ({ id: ++id })),
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    getAttribLocation: vi.fn((_program: unknown, name: string) => (name === 'position' ? 0 : 1)),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: vi.fn(() => ({ id: ++id })),
    useProgram: vi.fn(),
    uniformMatrix4fv: vi.fn(),
    enable: vi.fn(),
    depthFunc: vi.fn(),
    depthMask: vi.fn(),
    colorMask: vi.fn(),
    blendColor: vi.fn(),
    blendFunc: vi.fn(),
    disable: vi.fn(),
    drawArrays: vi.fn(),
  }
  return { calls, gl: calls as unknown as WebGL2RenderingContext }
}
const vertices = new Float32Array(18)
const layer = (primitive: 'triangles' | 'points', opacity?: () => number, offsetZ?: () => number) =>
  coloredVertexLayer({
    id: 'test-layer',
    origin: [0.3, 0.4, 0],
    vertices,
    primitive,
    opacity,
    offsetZ,
    vertexShader: 'vertex source',
    fragmentShader: 'fragment source',
  })
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const args = (matrix?: number[], modern = false) =>
  (modern
    ? { defaultProjectionData: { mainMatrix: matrix } }
    : { modelViewProjectionMatrix: matrix }) as unknown as Parameters<CustomLayerInterface['render']>[1]

describe('LiDAR colored vertex layer lifetime', () => {
  it('changes the vertical origin with the ground without uploading the mesh again', () => {
    const { gl, calls } = context()
    let offset = -0.001
    const item = layer('triangles', undefined, () => offset)
    item.onAdd?.({} as Map, gl)
    item.render(gl, args(identity, true))
    expect(calls.uniformMatrix4fv.mock.calls[0][2][14]).toBe(Math.fround(offset))
    offset = 0
    item.render(gl, args(identity, true))
    expect(calls.uniformMatrix4fv.mock.calls[1][2][14]).toBe(0)
    expect(calls.bufferData).toHaveBeenCalledTimes(1)
  })

  it('skips a hidden mesh and fades only its front surface without reuploading', () => {
    const { gl, calls } = context()
    let opacity = 0
    const item = layer('triangles', () => opacity)
    item.onAdd?.({} as Map, gl)
    item.render(gl, args(identity))
    expect(calls.drawArrays).not.toHaveBeenCalled()
    opacity = 0.4
    item.render(gl, args(identity))
    expect(calls.drawArrays).toHaveBeenCalledTimes(2)
    expect(calls.colorMask.mock.calls).toEqual([
      [false, false, false, false],
      [true, true, true, true],
    ])
    expect(calls.blendColor.mock.calls).toEqual([
      [0, 0, 0, 0.4],
      [0, 0, 0, 0],
    ])
    expect(calls.blendFunc).toHaveBeenCalledWith(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
    opacity = 1
    item.render(gl, args(identity))
    expect(calls.drawArrays).toHaveBeenCalledTimes(3)
    expect(calls.bufferData).toHaveBeenCalledTimes(1)
  })

  it.each(['triangles', 'points'] as const)(
    'draws %s with the original interleaving and local-origin projection',
    (primitive) => {
      const { gl, calls } = context(),
        item = layer(primitive)
      item.onAdd?.({} as Map, gl)
      expect(calls.bufferData).toHaveBeenCalledWith(calls.ARRAY_BUFFER, vertices, calls.STATIC_DRAW)
      expect(calls.vertexAttribPointer.mock.calls).toEqual([
        [0, 3, calls.FLOAT, false, 24, 0],
        [1, 3, calls.FLOAT, false, 24, 12],
      ])
      item.render(gl, args(identity, true))
      expect(calls.uniformMatrix4fv).toHaveBeenCalledWith(
        expect.anything(),
        false,
        new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, Math.fround(0.3), Math.fround(0.4), 0, 1]),
      )
      expect(calls.drawArrays).toHaveBeenCalledWith(primitive === 'triangles' ? calls.TRIANGLES : calls.POINTS, 0, 3)
      item.render(gl, args(identity))
      expect(calls.drawArrays).toHaveBeenCalledTimes(2)
      item.onRemove?.({} as Map, gl)
      item.onRemove?.({} as Map, gl)
      expect(calls.deleteShader).toHaveBeenCalledTimes(2)
      expect(calls.deleteProgram).toHaveBeenCalledTimes(1)
      expect(calls.deleteBuffer).toHaveBeenCalledTimes(1)
      expect(calls.deleteVertexArray).toHaveBeenCalledTimes(1)
      item.render(gl, args(identity))
      expect(calls.drawArrays).toHaveBeenCalledTimes(2)
    },
  )

  it('does not draw before setup or when neither projection matrix is available', () => {
    const { gl, calls } = context(),
      item = layer('triangles')
    item.render(gl, args(identity))
    item.onAdd?.({} as Map, gl)
    item.render(gl, args())
    expect(calls.drawArrays).not.toHaveBeenCalled()
  })

  it('releases already-created shaders when the second shader fails to compile', () => {
    const { gl, calls } = context(),
      item = layer('points')
    calls.getShaderParameter.mockReturnValueOnce(true).mockReturnValueOnce(false)
    expect(() => item.onAdd?.({} as Map, gl)).toThrow('compile failed')
    expect(calls.deleteShader).toHaveBeenCalledTimes(2)
    expect(calls.createProgram).not.toHaveBeenCalled()
  })

  it('is not an error when the graphics context went while the layer was added', () => {
    const { gl, calls } = context(),
      item = layer('triangles')
    calls.getShaderParameter.mockReturnValue(false)
    calls.isContextLost.mockReturnValue(true)
    expect(() => item.onAdd?.({} as Map, gl)).not.toThrow()
    item.render(gl, {} as never)
    expect(calls.drawArrays).not.toHaveBeenCalled()
  })

  it('releases a failed program and its shaders when linking fails', () => {
    const { gl, calls } = context(),
      item = layer('triangles')
    calls.getProgramParameter.mockReturnValue(false)
    expect(() => item.onAdd?.({} as Map, gl)).toThrow('link failed')
    expect(calls.deleteShader).toHaveBeenCalledTimes(2)
    expect(calls.deleteProgram).toHaveBeenCalledTimes(1)
    item.onRemove?.({} as Map, gl)
    expect(calls.deleteProgram).toHaveBeenCalledTimes(1)
  })
})
